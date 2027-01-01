import type { BiometricBatch } from './wellnessProtocol';

export type OutboxEnvelope = {
  deviceId: string;
  manifestHash: string;
  tokens: Array<{ stream: string; at: string; hash: string }>;
  body: BiometricBatch;
  pending: number;
};
export interface WellnessStore {
  enqueueWellness(owner: string, json: string): Promise<number>;
  peekWellness(owner: string): Promise<string | null>;
  acknowledgeWellness(owner: string, json: string): Promise<void>;
  pendingWellness(owner: string): Promise<number>;
}
export type UploadStatus = {
  state: 'idle' | 'saving' | 'uploading' | 'offline' | 'error';
  pending: number;
  message: string;
  httpStatus?: number;
  reason?: string;
};

export function uploadErrorText(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string' &&
    error.message.trim()
  )
    return error.message;
  if (typeof error === 'string' && error.trim()) return error;
  return 'No detailed reason was provided.';
}

export function uploadFailureMetadata(
  error: unknown,
): Pick<UploadStatus, 'httpStatus' | 'reason'> {
  const code =
    error && typeof error === 'object' && 'status' in error
      ? Number(error.status)
      : NaN;
  const text = uploadErrorText(error);
  const reason = /temperature|celsius|unit.*site/i.test(text)
    ? 'temperature-contract'
    : /future|calendar|timestamp|recording time/i.test(text)
    ? 'recording-time'
    : /sleep|duration|window/i.test(text)
    ? 'sleep-contract'
    : /manifest|capability|versioned/i.test(text)
    ? 'manifest-contract'
    : /1000|rows per batch/i.test(text)
    ? 'batch-size'
    : /HRV|metric\/unit/i.test(text)
    ? 'hrv-contract'
    : /heart-rate|heart rate/i.test(text)
    ? 'heart-rate-contract'
    : /steps|aggregation/i.test(text)
    ? 'steps-contract'
    : /BP estimate/i.test(text)
    ? 'bp-contract'
    : /ECG|samples|sample rate/i.test(text)
    ? 'ecg-contract'
    : /oxygen/i.test(text)
    ? 'oxygen-contract'
    : /pair this device/i.test(text)
    ? 'device-association'
    : /token|session|unauthoriz/i.test(text)
    ? 'authentication'
    : 'unspecified';
  return { ...(Number.isFinite(code) ? { httpStatus: code } : {}), reason };
}

/** Network availability is established by an acknowledged request, not by BLE connection state. */
export class WellnessSync {
  private stopped = false;
  private flight?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private failures = 0;
  private pending = 0;
  private rerun = false;
  constructor(
    private readonly options: {
      owner: string;
      store: WellnessStore;
      send: (deviceId: string, batch: BiometricBatch) => Promise<unknown>;
      status: (value: UploadStatus) => void;
      synced?: (deviceId: string) => void;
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
        pending: this.pending,
        message,
        ...(error ? uploadFailureMetadata(error) : {}),
      });
  }
  async enqueue(batch: BiometricBatch) {
    if (this.stopped) return;
    try {
      this.status('saving', 'Saving wellness uploads on this phone…');
      this.pending = await this.options.store.enqueueWellness(
        this.options.owner,
        JSON.stringify(batch),
      );
      if (this.stopped) return;
      await this.flush();
    } catch (error) {
      this.status('error', uploadErrorText(error));
    }
  }
  async resume() {
    if (this.stopped) return;
    try {
      this.pending = await this.options.store.pendingWellness(
        this.options.owner,
      );
      await this.flush();
    } catch (error) {
      this.status('error', uploadErrorText(error));
    }
  }
  flush(): Promise<void> {
    if (this.flight) {
      this.rerun = true;
      return this.flight;
    }
    if (this.stopped) return Promise.resolve();
    clearTimeout(this.timer);
    this.flight = this.transfer().finally(() => {
      this.flight = undefined;
      if (this.rerun && !this.stopped) {
        this.rerun = false;
        this.flush().catch(() => {});
      }
    });
    return this.flight;
  }
  private async transfer() {
    const changed = new Set<string>();
    try {
      for (let index = 0; index < 50 && !this.stopped; index++) {
        const serialized = await this.options.store.peekWellness(
          this.options.owner,
        );
        if (this.stopped) return;
        if (!serialized) {
          this.pending = 0;
          this.failures = 0;
          this.status('idle', 'Wellness uploads are up to date.');
          return;
        }
        const envelope = JSON.parse(serialized) as OutboxEnvelope;
        this.pending = envelope.pending;
        this.status('uploading', 'Uploading saved wellness records…');
        await this.options.send(envelope.deviceId, envelope.body);
        if (this.stopped) return;
        // ACK is conditional on the exact content hash; a newer edit stays queued.
        await this.options.store.acknowledgeWellness(
          this.options.owner,
          serialized,
        );
        changed.add(envelope.deviceId);
        this.failures = 0;
      }
      if (!this.stopped)
        this.timer = setTimeout(() => {
          this.flush().catch(() => {});
        }, 1000);
    } catch (error) {
      const status = (error as { status?: number }).status;
      const blocked =
        status !== undefined &&
        status >= 400 &&
        status < 500 &&
        ![408, 409, 429].includes(status);
      this.status(
        blocked ? 'error' : 'offline',
        blocked
          ? `Wellness sync needs attention (${status}). Saved records remain queued. ${uploadErrorText(
              error,
            )}`
          : 'Phone offline or server unavailable. Saved records will retry automatically.',
        error,
      );
      if (!this.stopped && !blocked) {
        const delay = Math.min(60000, 2000 * 2 ** Math.min(5, this.failures++));
        this.timer = setTimeout(() => {
          this.flush().catch(() => {});
        }, delay);
      }
    } finally {
      if (!this.stopped)
        for (const deviceId of changed) this.options.synced?.(deviceId);
    }
  }
  dispose() {
    this.stopped = true;
    clearTimeout(this.timer);
  }
}
