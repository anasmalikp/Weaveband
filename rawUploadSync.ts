import type { RawSyncUploadPayload } from './valdusSync';
import {
  uploadErrorText,
  uploadFailureMetadata,
  type UploadStatus,
} from './wellnessSync';

export type UploadOverview = {
  state: UploadStatus['state'];
  message: string;
  records: UploadStatus;
  batches: UploadStatus;
};

export function combinedUploadStatus(
  first: UploadStatus,
  second: UploadStatus,
): UploadOverview {
  const queues = { records: second, batches: first };
  const states = [first.state, second.state];
  if (states.includes('uploading'))
    return {
      ...queues,
      state: 'uploading',
      message: 'Uploading saved history',
    };
  if (states.includes('saving'))
    return { ...queues, state: 'saving', message: 'Saving upload on phone' };
  if (states.includes('error'))
    return {
      ...queues,
      state: 'error',
      message:
        second.state === 'error'
          ? 'Wellness records need attention'
          : 'History upload needs attention',
    };
  if (states.includes('offline'))
    return { ...queues, state: 'offline', message: 'Upload pending' };
  return {
    state: 'idle',
    ...queues,
    message:
      first.pending || second.pending ? 'Upload queued' : 'Uploads up to date',
  };
}

export interface RawUploadStore {
  enqueueRawUpload(owner: string, json: string): Promise<number>;
  peekRawUpload(owner: string): Promise<string | null>;
  acknowledgeRawUpload(owner: string, id: number): Promise<void>;
  pendingRawUploads(owner: string): Promise<number>;
  getCapturedRawAt(owner: string, device: string): Promise<string | null>;
}

/** Network retries consume only committed phone snapshots and never invoke BLE. */
export class RawUploadSync {
  private stopped = false;
  private flight?: Promise<void>;
  private rerun = false;
  private pending = 0;
  get owner() {
    return this.options.owner;
  }
  constructor(
    private readonly options: {
      owner: string;
      store: RawUploadStore;
      send: (payload: RawSyncUploadPayload) => Promise<unknown>;
      status: (value: UploadStatus) => void;
      active: () => boolean;
      synced?: (device: string) => void;
    },
  ) {}
  private status(
    state: UploadStatus['state'],
    message: string,
    error?: unknown,
  ) {
    if (!this.stopped)
      this.options.status({
        state,
        message,
        pending: this.pending,
        ...(error ? uploadFailureMetadata(error) : {}),
      });
  }
  async enqueue(payload: RawSyncUploadPayload) {
    if (this.stopped)
      throw new Error('Upload account changed. Saved band history was kept.');
    this.status('saving', 'Saving upload on phone');
    try {
      this.pending = await this.options.store.enqueueRawUpload(
        this.options.owner,
        JSON.stringify(payload),
      );
    } catch (error) {
      this.status('error', 'Could not save upload on phone');
      throw error;
    }
    if (this.stopped) return;
    this.status('idle', 'Upload queued');
    this.resume().catch(() => {});
  }
  capturedAt(device: string) {
    return this.options.store.getCapturedRawAt(this.options.owner, device);
  }
  resume(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.flight) {
      this.rerun = true;
      return this.flight;
    }
    this.flight = this.transfer().finally(() => {
      this.flight = undefined;
      if (this.rerun && !this.stopped) {
        this.rerun = false;
        this.resume().catch(() => {});
      }
    });
    return this.flight;
  }
  private async transfer() {
    const changed = new Set<string>();
    try {
      this.pending = await this.options.store.pendingRawUploads(
        this.options.owner,
      );
      while (!this.stopped && this.pending > 0 && this.options.active()) {
        const saved = await this.options.store.peekRawUpload(
          this.options.owner,
        );
        if (this.stopped || !this.options.active()) break;
        if (!saved) {
          this.pending = 0;
          break;
        }
        const envelope = JSON.parse(saved) as {
          id: number;
          payload: RawSyncUploadPayload;
        };
        if (
          !Number.isSafeInteger(envelope.id) ||
          envelope.id < 1 ||
          !envelope.payload?.deviceId
        )
          throw new Error(
            'Saved upload could not be opened. It has been kept on this phone.',
          );
        this.status('uploading', 'Uploading saved history');
        await this.options.send(envelope.payload);
        if (this.stopped) return;
        await this.options.store.acknowledgeRawUpload(
          this.options.owner,
          envelope.id,
        );
        changed.add(envelope.payload.deviceId);
        this.pending = await this.options.store.pendingRawUploads(
          this.options.owner,
        );
      }
      this.status(
        'idle',
        this.pending ? 'Upload queued' : 'Uploads up to date',
      );
    } catch (error) {
      const status =
        error && typeof error === 'object' && 'status' in error
          ? Number(error.status)
          : 0;
      this.status(
        status >= 400 && status < 500 ? 'error' : 'offline',
        status >= 400 && status < 500
          ? `History upload rejected (${status}). ${uploadErrorText(error)}`
          : 'Upload pending · tap Retry upload',
        error,
      );
    } finally {
      if (!this.stopped && this.options.active())
        for (const device of changed) this.options.synced?.(device);
    }
  }
  dispose() {
    this.stopped = true;
  }
}
