import {
  RawUploadSync,
  combinedUploadStatus,
  type RawUploadStore,
} from '../rawUploadSync';
import type { RawSyncUploadPayload } from '../valdusSync';

const payload: RawSyncUploadPayload = {
  deviceId: 'AA:BB:CC:DD:EE:FF',
  deviceModel: 'vigor',
  syncTimestamp: '2026-12-31T10:00:00.000Z',
  originBlocks: [{ timestamp: '2026-12-31T09:00:00.000Z', heartRateBpm: 72 }],
  sleepIntervals: [],
  gpsWorkouts: [],
  ecgSpotChecks: [],
};

test('unchanged workout-only refreshes avoid BLE-independent queue writes and HTTP after acknowledgement', async () => {
  const { store } = storage();
  const send = jest.fn(async (_body: RawSyncUploadPayload) => {});
  const worker = new RawUploadSync({
    owner: 'account-a',
    store,
    send,
    status: jest.fn(),
    active: () => true,
  });
  const workoutOnly = {
    ...payload,
    originBlocks: [],
    gpsWorkouts: [
      {
        startTime: '2026-12-31T08:00:00Z',
        durationSeconds: 60,
        avgHeartRateBpm: 120,
      },
    ],
  };
  await worker.enqueue(workoutOnly);
  await worker.resume();
  for (let i = 0; i < 20; i++)
    await worker.enqueue({
      ...workoutOnly,
      syncTimestamp: `2026-12-31T10:00:${String(i + 1).padStart(2, '0')}.000Z`,
    });
  expect(send).toHaveBeenCalledTimes(1);
  expect(store.enqueueRawUpload).toHaveBeenCalledTimes(1);
  worker.forgetWorkouts(payload.deviceId);
  await worker.enqueue(workoutOnly);
  await worker.resume();
  expect(send).toHaveBeenCalledTimes(2);
  worker.dispose();
});

test('failed HTTP never suppresses an unacknowledged workout on retry', async () => {
  const { store, rows } = storage();
  const send = jest
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(undefined);
  const worker = new RawUploadSync({
    owner: 'account-a',
    store,
    send,
    status: jest.fn(),
    active: () => true,
  });
  const workoutOnly = {
    ...payload,
    originBlocks: [],
    gpsWorkouts: [{ startTime: '2026-12-31T08:00:00Z', durationSeconds: 60 }],
  };
  await worker.enqueue(workoutOnly);
  // Join any in-flight upload without introducing a timer or another band read.
  await worker.resume();
  if (rows.size) await worker.resume();
  expect(send.mock.calls.every(args => args[0].gpsWorkouts.length === 1)).toBe(
    true,
  );
  expect(rows.size).toBe(0);
  worker.dispose();
});

test('purging during an upload cannot restore an acknowledged-workout cache entry', async () => {
  const { store } = storage();
  let release!: () => void, started!: () => void;
  const entered = new Promise<void>(resolve => {
    started = resolve;
  });
  const send = jest
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          release = resolve;
          started();
        }),
    )
    .mockResolvedValue(undefined);
  const worker = new RawUploadSync({
    owner: 'account-a',
    store,
    send,
    status: jest.fn(),
    active: () => true,
  });
  const workoutOnly = {
    ...payload,
    originBlocks: [],
    gpsWorkouts: [{ startTime: '2026-12-31T08:00:00Z', durationSeconds: 60 }],
  };
  await worker.enqueue(workoutOnly);
  await entered;
  worker.forgetWorkouts(payload.deviceId);
  release();
  await worker.resume();
  await worker.enqueue(workoutOnly);
  await worker.resume();
  expect(send).toHaveBeenCalledTimes(2);
  worker.dispose();
});

test('pending offline snapshots retain workout records until the server acknowledges them', async () => {
  const { store } = storage();
  let active = false;
  const send = jest.fn(async (_body: RawSyncUploadPayload) => {});
  const worker = new RawUploadSync({
    owner: 'account-a',
    store,
    send,
    status: jest.fn(),
    active: () => active,
  });
  const workoutOnly = {
    ...payload,
    originBlocks: [],
    gpsWorkouts: [{ startTime: '2026-12-31T08:00:00Z', durationSeconds: 60 }],
  };
  await worker.enqueue(workoutOnly);
  await worker.resume();
  await worker.enqueue(workoutOnly);
  await worker.resume();
  expect(send).not.toHaveBeenCalled();
  active = true;
  await worker.resume();
  expect(send).toHaveBeenCalledTimes(2);
  expect(
    send.mock.calls.every(
      args => (args[0] as RawSyncUploadPayload).gpsWorkouts.length === 1,
    ),
  ).toBe(true);
  worker.dispose();
});
function storage() {
  let id = 0;
  const rows = new Map<
    number,
    { owner: string; payload: RawSyncUploadPayload }
  >();
  const checkpoints = new Map<string, string>();
  const store: RawUploadStore = {
    enqueueRawUpload: jest.fn(async (owner, json) => {
      const body = JSON.parse(json) as RawSyncUploadPayload;
      rows.set(++id, { owner, payload: body });
      checkpoints.set(owner + body.deviceId, body.syncTimestamp);
      return [...rows.values()].filter(row => row.owner === owner).length;
    }),
    pendingRawUploads: jest.fn(
      async owner =>
        [...rows.values()].filter(row => row.owner === owner).length,
    ),
    peekRawUpload: jest.fn(async owner => {
      const next = [...rows.entries()].find(([, row]) => row.owner === owner);
      return next
        ? JSON.stringify({ id: next[0], payload: next[1].payload })
        : null;
    }),
    acknowledgeRawUpload: jest.fn(async (owner, key) => {
      if (rows.get(key)?.owner === owner) rows.delete(key);
    }),
    getCapturedRawAt: jest.fn(
      async (owner, device) => checkpoints.get(owner + device) ?? null,
    ),
  };
  return { store, rows };
}

test('saving resolves while HTTP is still pending; acknowledgement follows server success', async () => {
  const { store, rows } = storage();
  const status = jest.fn();
  let finish!: () => void;
  let started!: () => void;
  const sending = new Promise<void>(resolve => {
    started = resolve;
  });
  const send = jest.fn(
    () =>
      new Promise<void>(resolve => {
        finish = resolve;
        started();
      }),
  );
  const worker = new RawUploadSync({
    owner: 'account-a',
    store,
    send,
    status,
    active: () => true,
  });
  await worker.enqueue(payload);
  await sending;
  expect(rows.size).toBe(1);
  expect(store.acknowledgeRawUpload).not.toHaveBeenCalled();
  expect(status).toHaveBeenLastCalledWith(
    expect.objectContaining({ state: 'uploading', pending: 1 }),
  );
  finish();
  await worker.resume();
  expect(rows.size).toBe(0);
  expect(store.acknowledgeRawUpload).toHaveBeenCalledWith('account-a', 1);
  worker.dispose();
});

test('network failure survives worker restart and retries the identical saved payload', async () => {
  const { store, rows } = storage();
  let active = false;
  const status = jest.fn();
  const failed = new RawUploadSync({
    owner: 'account-a',
    store,
    status,
    active: () => active,
    send: async () => {
      throw new Error('Offline');
    },
  });
  await failed.enqueue(payload);
  await failed.resume();
  active = true;
  await failed.resume();
  expect(rows.size).toBe(1);
  expect(status).toHaveBeenLastCalledWith(
    expect.objectContaining({ state: 'offline' }),
  );
  expect(await failed.capturedAt(payload.deviceId)).toBe(payload.syncTimestamp);
  failed.dispose();
  const send = jest.fn(async (_body: RawSyncUploadPayload) => {});
  const restarted = new RawUploadSync({
    owner: 'account-a',
    store,
    status,
    active: () => true,
    send,
  });
  await restarted.resume();
  expect(send).toHaveBeenCalledWith(payload);
  expect(rows.size).toBe(0);
  restarted.dispose();
});

test('another account cannot send or acknowledge the queued owner data', async () => {
  const { store, rows } = storage();
  await store.enqueueRawUpload('account-a', JSON.stringify(payload));
  const send = jest.fn();
  const worker = new RawUploadSync({
    owner: 'account-b',
    store,
    send,
    status: jest.fn(),
    active: () => true,
  });
  await worker.resume();
  expect(send).not.toHaveBeenCalled();
  expect(rows.size).toBe(1);
  expect(await worker.capturedAt(payload.deviceId)).toBeNull();
  worker.dispose();
});

test('storage failure does not send data or advance the durable capture checkpoint', async () => {
  const { store } = storage();
  (store.enqueueRawUpload as jest.Mock).mockRejectedValueOnce(
    new Error('Disk full'),
  );
  const send = jest.fn();
  const status = jest.fn();
  const worker = new RawUploadSync({
    owner: 'account-a',
    store,
    send,
    status,
    active: () => true,
  });
  await expect(worker.enqueue(payload)).rejects.toThrow('Disk full');
  expect(send).not.toHaveBeenCalled();
  expect(status).toHaveBeenLastCalledWith(
    expect.objectContaining({ state: 'error' }),
  );
  expect(await worker.capturedAt(payload.deviceId)).toBeNull();
  worker.dispose();
});

test('a server rejection retains the snapshot and reports upload attention instead of a band failure', async () => {
  const { store, rows } = storage();
  await store.enqueueRawUpload('account-a', JSON.stringify(payload));
  const status = jest.fn();
  const worker = new RawUploadSync({
    owner: 'account-a',
    store,
    status,
    active: () => true,
    send: async () => {
      throw { status: 400 };
    },
  });
  await worker.resume();
  expect(rows.size).toBe(1);
  expect(store.acknowledgeRawUpload).not.toHaveBeenCalled();
  expect(status).toHaveBeenLastCalledWith(
    expect.objectContaining({ state: 'error', pending: 1 }),
  );
  worker.dispose();
});

test('background pause leaves data queued without upload polling and concurrent retries share a flight', async () => {
  const { store, rows } = storage();
  const send = jest.fn(async (_body: RawSyncUploadPayload) => {});
  let active = false;
  const worker = new RawUploadSync({
    owner: 'account-a',
    store,
    send,
    status: jest.fn(),
    active: () => active,
  });
  await worker.enqueue(payload);
  await worker.resume();
  expect(send).not.toHaveBeenCalled();
  expect(rows.size).toBe(1);
  active = true;
  await Promise.all([worker.resume(), worker.resume(), worker.resume()]);
  expect(send).toHaveBeenCalledTimes(1);
  worker.dispose();
});

test('logging out during HTTP prevents acknowledgement by the disposed worker', async () => {
  const { store, rows } = storage();
  await store.enqueueRawUpload('account-a', JSON.stringify(payload));
  let finish!: () => void;
  const worker = new RawUploadSync({
    owner: 'account-a',
    store,
    status: jest.fn(),
    active: () => true,
    send: () =>
      new Promise<void>(resolve => {
        finish = resolve;
      }),
  });
  const flight = worker.resume();
  for (let i = 0; i < 4; i++) await Promise.resolve();
  worker.dispose();
  finish();
  await flight;
  expect(store.acknowledgeRawUpload).not.toHaveBeenCalled();
  expect(rows.size).toBe(1);
});

test('upload presentation keeps record and batch counts separate and prioritizes upload activity', () => {
  expect(
    combinedUploadStatus(
      { state: 'idle', pending: 2, message: '' },
      { state: 'uploading', pending: 1, message: '' },
    ),
  ).toEqual({
    state: 'uploading',
    records: { state: 'uploading', pending: 1, message: '' },
    batches: { state: 'idle', pending: 2, message: '' },
    message: 'Uploading saved history',
  });
});

test('draining multiple saved batches refreshes scores once per device', async () => {
  const { store } = storage();
  await store.enqueueRawUpload('account-a', JSON.stringify(payload));
  await store.enqueueRawUpload(
    'account-a',
    JSON.stringify({ ...payload, syncTimestamp: '2026-12-31T11:00:00.000Z' }),
  );
  const send = jest.fn(async () => {}),
    synced = jest.fn();
  const worker = new RawUploadSync({
    owner: 'account-a',
    store,
    send,
    synced,
    status: jest.fn(),
    active: () => true,
  });
  await worker.resume();
  expect(send).toHaveBeenCalledTimes(2);
  expect(synced).toHaveBeenCalledTimes(1);
  worker.dispose();
});

test('a history-upload rejection keeps its actual HTTP code and server reason', async () => {
  const { store } = storage();
  await store.enqueueRawUpload('account-a', JSON.stringify(payload));
  const status = jest.fn();
  const worker = new RawUploadSync({
    owner: 'account-a',
    store,
    status,
    active: () => true,
    send: async () => {
      throw Object.assign(new Error('Pair this device before uploading.'), {
        status: 404,
      });
    },
  });
  await worker.resume();
  expect(status).toHaveBeenLastCalledWith(
    expect.objectContaining({
      message: expect.stringContaining(
        '(404). Pair this device before uploading.',
      ),
    }),
  );
  worker.dispose();
});
