import {
  WellnessSync,
  uploadFailureMetadata,
  type WellnessStore,
  type OutboxEnvelope,
} from '../wellnessSync';
import { deviceManifest } from '../wellnessProtocol';
import { emptyHealthCache } from '../healthSync';

const body = {
  version: 1 as const,
  deviceCapabilities: deviceManifest(emptyHealthCache('band')),
};
function setup() {
  const rows = new Map<string, string>();
  let version = 0;
  const store: WellnessStore = {
    enqueueWellness: jest.fn(async (owner, json) => {
      rows.set(
        owner,
        JSON.stringify({
          deviceId: 'band',
          manifestHash: String(++version),
          tokens: [],
          body: JSON.parse(json),
          pending: 1,
        }),
      );
      return 1;
    }),
    peekWellness: jest.fn(async owner => rows.get(owner) ?? null),
    pendingWellness: jest.fn(async owner => (rows.has(owner) ? 1 : 0)),
    acknowledgeWellness: jest.fn(async (owner, json) => {
      if (rows.get(owner) === json) rows.delete(owner);
    }),
  };
  const send = jest.fn(
    async (_device: string, _batch: OutboxEnvelope['body']) => {},
  );
  const status = jest.fn();
  const sync = new WellnessSync({ owner: 'accountA', store, send, status });
  return { rows, store, send, status, sync };
}
afterEach(() => jest.useRealTimers());
test('failed upload remains durable and is acknowledged only after a later success', async () => {
  jest.useFakeTimers();
  const task = setup();
  task.send.mockRejectedValueOnce(new Error('offline'));
  await task.sync.enqueue(body);
  expect(task.rows.has('accountA')).toBe(true);
  expect(task.store.acknowledgeWellness).not.toHaveBeenCalled();
  await task.sync.resume();
  expect(task.rows.size).toBe(0);
  expect(task.store.acknowledgeWellness).toHaveBeenCalledTimes(1);
  task.sync.dispose();
});
test('concurrent triggers share one upload; an updated packet survives an older ACK', async () => {
  const task = setup();
  let release!: () => void;
  task.send.mockImplementationOnce(
    () =>
      new Promise<void>(resolve => {
        release = resolve;
      }),
  );
  const first = task.sync.enqueue(body);
  for (let index = 0; index < 10 && !release; index++) await Promise.resolve();
  expect(task.send).toHaveBeenCalledTimes(1);
  const second = task.sync.enqueue(body);
  await Promise.resolve();
  release();
  await Promise.all([first, second]);
  expect(task.send).toHaveBeenCalledTimes(2);
  expect(task.rows.size).toBe(0);
  task.sync.dispose();
});
test('logout stops acknowledgements and isolates the queued account', async () => {
  const task = setup();
  task.rows.set('accountB', 'private');
  task.send.mockImplementationOnce(async () => {
    task.sync.dispose();
  });
  await task.sync.enqueue(body);
  expect(task.store.acknowledgeWellness).not.toHaveBeenCalled();
  expect(task.rows.has('accountA')).toBe(true);
  expect(task.rows.get('accountB')).toBe('private');
});

test('plain HTTP errors retain the rejection reason and metadata without acknowledging records', async () => {
  const task = setup();
  task.send.mockRejectedValueOnce({
    status: 422,
    message: 'Invalid temperature or unverified unit.',
  });
  await task.sync.enqueue(body);
  expect(task.status).toHaveBeenLastCalledWith(
    expect.objectContaining({
      state: 'error',
      httpStatus: 422,
      reason: 'temperature-contract',
      message: expect.stringContaining(
        'Invalid temperature or unverified unit.',
      ),
    }),
  );
  expect(task.store.acknowledgeWellness).not.toHaveBeenCalled();
  expect(task.rows.size).toBe(1);
  task.sync.dispose();
});

test('upload diagnostics classify errors without copying record values', () => {
  expect(
    uploadFailureMetadata({
      status: 422,
      message: 'Invalid or future recording time.',
    }),
  ).toEqual({ httpStatus: 422, reason: 'recording-time' });
});
