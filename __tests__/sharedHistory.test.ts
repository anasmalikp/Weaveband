import { SharedHistory } from '../sharedHistory';
import { HealthSync, emptyHealthCache, type SyncBand } from '../healthSync';
import {
  runSequentialValdusSync,
  type ValdusNativeBridge,
} from '../valdusSync';

const address = 'AA:BB:CC:DD:EE:FF';
const now = new Date('2026-12-31T12:00:00').getTime();
const recordedAt = new Date('2026-12-31T09:00:00').toISOString();
const daily = [
  {
    kind: 'daily',
    date: '2026-12-31',
    clock: '09:00',
    values: {
      heartRate: 72,
      systolic: 118,
      diastolic: 76,
      glucose: 5,
      stress: 20,
      temperature: 36,
      steps: 12,
    },
  },
];
const raw = [{ timestamp: recordedAt, heartRateBpm: 72, steps: 12 }];

test('health and sleep share one durable checkpoint lookup per sync', async () => {
  const capturedAt = jest.fn(async () => null);
  const { native } = setup();
  const shared = new SharedHistory({
    native,
    current: () => true,
    capturedAt,
    now: () => now,
  });
  await Promise.all([
    shared.daily({ historyDays: 7 }),
    shared.sleep({ historyDays: 7 }),
  ]);
  expect(capturedAt).toHaveBeenCalledTimes(1);
});

function setup() {
  let current = true;
  const native = {
    deviceCommand: jest.fn(async () => ({ daily, originBlocks: raw, days: 7 })),
    readSharedSleepHistory: jest.fn(async () => ({
      sleep: { records: [], days: 7, truncated: false },
      sleepSessions: [],
    })),
  };
  const shared = new SharedHistory({
    native,
    current: () => current,
    capturedAt: async () => null,
    now: () => now,
  });
  return {
    shared,
    native,
    changed: () => {
      current = false;
    },
  };
}

test('one history capture supplies both local cache and backend payload without legacy rereads', async () => {
  const { shared, native } = setup();
  let saved = emptyHealthCache(address);
  const legacy = jest.fn(async () => {
    throw new Error('A duplicate legacy history read was attempted');
  });
  const band = {
    getFeatures: async () => ({
      originProtocolVersion: 5,
      historyDays: 7,
      singleDayHistory: true,
    }),
    readBattery: async () => ({
      isPercent: true,
      value: 80,
      powerMode: 0,
      low: false,
    }),
    readActivity: async () => ({ steps: 1234, distance: 1, calories: 42 }),
    deviceCommand: legacy,
    readSleep: legacy,
    readSleepDay: legacy,
    getHealthCache: async () => saved,
    saveHealthCache: async (_address: string, value: typeof saved) => {
      saved = value;
    },
  } as unknown as SyncBand;
  const controller = new HealthSync({
    address,
    band,
    exclusive: work => work(),
    ready: () => true,
    publish: jest.fn(),
    status: jest.fn(),
  });
  await controller.restore();
  await controller.sync(shared);
  expect(saved.datasets.daily[0].values).toEqual(daily[0].values);
  const upload = jest.fn(async () => {});
  const checkpoint = jest.fn();
  const bridge: ValdusNativeBridge = {
    authenticateAndGetCapabilities: async () => ({
      deviceId: address,
      originProtocolVersion: 5,
    }),
    enableContinuousTracking: legacy,
    syncRawOriginData: () => shared.originBlocks(),
    syncRawSleepData: () => shared.sleepSessions(),
    setLastSyncedTimestamp: checkpoint,
  };
  await runSequentialValdusSync(bridge, {
    deviceId: address,
    now: () => now,
    upload,
    advanceCheckpoint: false,
  });
  expect(upload).toHaveBeenCalledWith(
    expect.objectContaining({ originBlocks: raw }),
  );
  expect(native.deviceCommand).toHaveBeenCalledTimes(1);
  expect(native.deviceCommand).toHaveBeenCalledWith('sharedOriginHistory', {
    days: 7,
  });
  expect(native.readSharedSleepHistory).toHaveBeenCalledTimes(1);
  expect(legacy).not.toHaveBeenCalled();
  expect(checkpoint).not.toHaveBeenCalled();
});

test('concurrent consumers share one snapshot and a new sync gets a fresh one', async () => {
  const { shared, native } = setup();
  await Promise.all([
    shared.daily({ historyDays: 7 }),
    shared.daily({ historyDays: 7 }),
  ]);
  await shared.originBlocks();
  expect(native.deviceCommand).toHaveBeenCalledTimes(1);
  const fresh = new SharedHistory({
    native,
    capturedAt: async () => null,
    current: () => true,
    now: () => now,
  });
  await fresh.daily({ historyDays: 7 });
  expect(native.deviceCommand).toHaveBeenCalledTimes(2);
});

test('unified window covers both the local and captured-upload checkpoint without losing older UI data', async () => {
  const { native } = setup();
  const shared = new SharedHistory({
    native,
    capturedAt: async () => new Date(now - 3600000).toISOString(),
    current: () => true,
    now: () => now,
  });
  await shared.daily({ historyDays: 7 }, now - 3600000);
  expect(native.deviceCommand).toHaveBeenCalledWith('sharedOriginHistory', {
    days: 2,
  });
  const cold = new SharedHistory({
    native,
    capturedAt: async () => new Date(now - 3600000).toISOString(),
    current: () => true,
    now: () => now,
  });
  await cold.daily({ historyDays: 7 });
  expect(native.deviceCommand).toHaveBeenLastCalledWith('sharedOriginHistory', {
    days: 7,
  });
});

test('incomplete snapshots and stale-band completion cannot become upload history', async () => {
  const { shared, native, changed } = setup();
  let finish!: (value: unknown) => void;
  native.deviceCommand.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }) as never,
  );
  const pending = shared.daily({ historyDays: 7 });
  for (let i = 0; i < 4; i++) await Promise.resolve();
  changed();
  finish({ daily, originBlocks: raw, days: 7 });
  await expect(pending).rejects.toThrow('Band changed');
  const incomplete = setup();
  incomplete.native.readSharedSleepHistory.mockResolvedValueOnce({
    sleep: { records: [], days: 7, truncated: true },
    sleepSessions: [],
  });
  await expect(incomplete.shared.sleep({ historyDays: 7 })).rejects.toThrow(
    'Incomplete',
  );
});
