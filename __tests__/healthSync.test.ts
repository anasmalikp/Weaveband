import {
  HealthSync,
  cachedSleep,
  emptyHealthCache,
  mergeHistory,
  syncDays,
  type HealthCache,
  type SyncBand,
} from '../healthSync';

const address = 'AA:BB:CC:DD:EE:FF';

test('unchanged capabilities avoid a redundant encrypted cache write', async () => {
  const h = setup();
  await h.sync.sync();
  const first = h.band.saveHealthCache.mock.calls.length;
  h.band.saveHealthCache.mockClear();
  await h.sync.sync();
  expect(h.band.saveHealthCache.mock.calls.length).toBe(first - 1);
  expect(h.status).toHaveBeenLastCalledWith(
    expect.objectContaining({ phase: 'success' }),
  );
});
test('progressing datasets are not aborted by the old whole-sync three-minute deadline', async () => {
  const h = setup();
  let now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
  h.band.readActivity.mockImplementationOnce(async () => {
    now += 181000;
    return { steps: 4000, distance: 2, calories: 100 };
  });
  try {
    await h.sync.sync();
    expect(h.status).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: 'success' }),
    );
    expect(h.durable().datasets.daily).toHaveLength(1);
  } finally {
    clock.mockRestore();
  }
});
const row = {
  kind: 'daily',
  date: '2026-12-09',
  clock: '12:05',
  values: { heartRate: 72 },
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function setup(saved: HealthCache | null = null) {
  let durable = saved;
  let ready = true;
  const band = {
    getFeatures: jest.fn(async () => ({})),
    readBattery: jest.fn(async () => ({
      isPercent: true,
      value: 80,
      powerMode: 0,
      low: false,
    })),
    readActivity: jest.fn(async () => ({
      steps: 4000,
      distance: 2,
      calories: 100,
    })),
    readSleep: jest.fn(async () => ({
      records: [],
      days: 3,
      truncated: false,
    })),
    deviceCommand: jest.fn(async () => [row]),
    getHealthCache: jest.fn(async () => durable),
    saveHealthCache: jest.fn(async (_mac: string, cache: HealthCache) => {
      durable = JSON.parse(JSON.stringify(cache));
    }),
  };
  const publish = jest.fn();
  const status = jest.fn();
  const exclusive = jest.fn(async (work: () => Promise<void>) => work());
  const sync = new HealthSync({
    address,
    band: band as SyncBand,
    exclusive,
    publish,
    status,
    ready: () => ready,
  });
  return {
    band,
    sync,
    publish,
    status,
    exclusive,
    durable: () => durable!,
    disconnect: () => {
      ready = false;
      sync.cancel();
    },
    reconnect: () => {
      ready = true;
    },
  };
}
test('overlapping open, foreground, pull and ready triggers share one transfer', async () => {
  const h = setup();
  const waiting = deferred<{}>();
  h.band.getFeatures.mockReturnValueOnce(waiting.promise);
  const open = h.sync.sync();
  expect(h.sync.sync()).toBe(open);
  expect(h.sync.sync()).toBe(open);
  waiting.resolve({});
  await open;
  expect(h.exclusive).toHaveBeenCalledTimes(1);
  expect(h.band.deviceCommand).toHaveBeenCalledTimes(1);
  expect(h.durable().lastSuccessAt).toBeGreaterThan(0);
});
test('repeated full batches upsert records and preserve older records', async () => {
  const h = setup();
  await h.sync.sync();
  h.band.deviceCommand.mockResolvedValueOnce([row, { ...row, clock: '12:10' }]);
  await h.sync.sync();
  expect(h.durable().datasets.daily).toHaveLength(2);
  await h.sync.sync();
  expect(h.durable().datasets.daily).toHaveLength(2);
});
test('cache is published before any BLE command, including when offline', async () => {
  const saved = {
    ...emptyHealthCache(address),
    datasets: { daily: [row] },
    lastSuccessAt: 123,
  };
  const h = setup(saved);
  h.disconnect();
  await h.sync.restore();
  expect(h.publish).toHaveBeenLastCalledWith(saved);
  await h.sync.sync();
  expect(h.band.deviceCommand).not.toHaveBeenCalled();
  expect(h.durable()).toEqual(saved);
});
test('storage failure does not publish records or advance their checkpoint', async () => {
  const h = setup();
  h.band.saveHealthCache.mockImplementation(async (_mac, cache) => {
    if (cache.datasets.daily) throw new Error('Disk full');
  });
  await h.sync.sync();
  expect(h.publish.mock.calls.some(([cache]) => cache.datasets.daily)).toBe(
    false,
  );
  expect(h.status).toHaveBeenLastCalledWith({
    phase: 'error',
    message: 'Disk full',
  });
});
test('interrupted transfer keeps completed batches and retries after ready reconnect', async () => {
  const h = setup();
  const pending = deferred<(typeof row)[]>();
  h.band.deviceCommand.mockReturnValueOnce(pending.promise);
  const active = h.sync.sync();
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  h.disconnect();
  h.reconnect();
  const retry = h.sync.sync();
  pending.reject(new Error('Band disconnected'));
  await active;
  await retry;
  expect(h.durable().datasets.daily).toEqual([row]);
  expect(h.band.deviceCommand).toHaveBeenCalledTimes(2);
});
test('timeout leaves prior history and success timestamp intact', async () => {
  const saved = {
    ...emptyHealthCache(address),
    datasets: { daily: [row] },
    lastSuccessAt: 123,
  };
  const h = setup(saved);
  await h.sync.restore();
  h.band.deviceCommand.mockRejectedValueOnce(
    new Error('History transfer timed out'),
  );
  await h.sync.sync();
  expect(h.durable().datasets.daily).toEqual([row]);
  expect(h.durable().lastSuccessAt).toBe(123);
  expect(h.status.mock.calls.at(-1)?.[0].phase).toBe('error');
});
test('only advertised optional SDK streams are read', async () => {
  const h = setup();
  h.band.getFeatures.mockResolvedValue({
    hrvHistory: true,
    oxygenHistory: false,
    temperatureHistory: true,
    manualHistory: true,
  });
  await h.sync.sync();
  expect(h.band.deviceCommand.mock.calls).toEqual([
    ['dailyHistory', {}],
    ['metricHistory', { kind: 'hrv' }],
    ['metricHistory', { kind: 'temperature' }],
    ['manualHistory', {}],
  ]);
});
test('sleep identity survives day-offset changes; cached offsets advance with the calendar', () => {
  const sleep = {
    date: '2026-12-09',
    start: '23:00',
    end: '06:00',
    dayOffset: 0,
  };
  const merged = mergeHistory(
    [sleep],
    [{ ...sleep, id: 'changed', dayOffset: 1 }],
    true,
  );
  expect(merged).toHaveLength(1);
  const report = cachedSleep(
    { ...emptyHealthCache(address), datasets: { sleep: merged } },
    new Date('2026-12-11T12:00:00').getTime(),
  );
  expect(report?.records[0].dayOffset).toBe(2);
});
test('overlapping partial fields merge without deleting previous values', () => {
  expect(
    mergeHistory([row], [{ ...row, values: { temperature: 36.5 } }])[0].values,
  ).toEqual({ heartRate: 72, temperature: 36.5 });
  expect(mergeHistory([], [{ kind: 'manual', timeStamp: 123 }])).toHaveLength(
    1,
  );
  expect(() => mergeHistory([], [{ kind: 'unknown' }])).toThrow(
    'recording time',
  );
});

test('incremental windows overlap yesterday and fall back to full retention after long gaps', () => {
  const now = new Date('2026-12-10T12:00:00').getTime();
  expect(syncDays(now - 3600000, 7, now)).toEqual([0, 1]);
  expect(syncDays(new Date('2026-12-08T12:00:00').getTime(), 7, now)).toEqual([
    0, 1, 2, 3,
  ]);
  expect(syncDays(now - 8 * 86400000, 7, now)).toBeUndefined();
  expect(syncDays(now + 1, 7, now)).toBeUndefined();
});
test('initial sync reads all origin history, subsequent sync uses SDK selected-day options', async () => {
  const h = setup();
  h.band.getFeatures.mockResolvedValue({
    singleDayHistory: true,
    historyDays: 7,
  });
  await h.sync.sync();
  expect(h.band.deviceCommand).toHaveBeenLastCalledWith('dailyHistory', {});
  h.band.deviceCommand.mockClear();
  await h.sync.sync();
  expect(h.band.deviceCommand.mock.calls).toEqual([
    ['dailyHistory', { day: 0 }],
    ['dailyHistory', { day: 1 }],
  ]);
  expect(h.durable().datasets.daily).toHaveLength(1);
});

test('bundled origin protocols do not issue competing optional history transfers', async () => {
  const h = setup();
  h.band.getFeatures.mockResolvedValue({
    originProtocolVersion: 3,
    hrvHistory: true,
    oxygenHistory: true,
    temperatureHistory: true,
  });
  await h.sync.sync();
  expect(h.band.deviceCommand.mock.calls).toEqual([['dailyHistory', {}]]);
});
test('live sensor support alone never enables a dedicated history command', async () => {
  const h = setup();
  h.band.getFeatures.mockResolvedValue({
    oxygen: true,
    hrv: true,
    temperature: true,
  });
  await h.sync.sync();
  expect(h.band.deviceCommand.mock.calls).toEqual([['dailyHistory', {}]]);
});

test('disconnect during disk restore cannot erase the previously persisted history', async () => {
  const saved = { ...emptyHealthCache(address), datasets: { daily: [row] } };
  const h = setup();
  const disk = deferred<HealthCache>();
  h.band.getHealthCache.mockReturnValueOnce(disk.promise);
  const restored = h.sync.restore();
  h.disconnect();
  disk.resolve(saved);
  await restored;
  expect(h.publish).toHaveBeenLastCalledWith(saved);
  h.reconnect();
  h.band.deviceCommand.mockResolvedValueOnce([]);
  await h.sync.sync();
  expect(h.durable().datasets.daily).toEqual([row]);
});

test('SDK progress is monotonic within an owned stage and ignored after cancellation', async () => {
  const h = setup();
  const entered = deferred<void>();
  const release = deferred<(typeof row)[]>();
  h.band.deviceCommand.mockImplementationOnce(() => {
    entered.resolve();
    return release.promise;
  });
  const sync = h.sync.sync();
  await entered.promise;
  h.sync.reportProgress(60);
  const first = h.status.mock.calls.at(-1)![0];
  expect(first.stage).toBe('daily');
  expect(first.progress).toBeGreaterThan(50);
  expect(first.progress).toBeLessThan(75);
  h.sync.reportProgress(10);
  expect(h.status.mock.calls.at(-1)![0].progress).toBe(first.progress);
  h.disconnect();
  const count = h.status.mock.calls.length;
  h.sync.reportProgress(100);
  expect(h.status.mock.calls).toHaveLength(count);
  release.resolve([row]);
  await sync;
  expect(h.status.mock.calls.at(-1)![0].phase).toBe('error');
});

test('disconnect after a disk commit retains that batch for the next flight', async () => {
  const h = setup();
  const commit = deferred<void>();
  const entered = deferred<void>();
  const save = h.band.saveHealthCache.getMockImplementation()!;
  let blocked = false;
  h.band.saveHealthCache.mockImplementation(async (mac, cache) => {
    await save(mac, cache);
    if (cache.datasets.daily && !blocked) {
      blocked = true;
      entered.resolve();
      await commit.promise;
    }
  });
  const sync = h.sync.sync();
  await entered.promise;
  h.disconnect();
  commit.resolve();
  await sync;
  h.reconnect();
  h.band.deviceCommand.mockResolvedValueOnce([]);
  await h.sync.sync();
  expect(h.durable().datasets.daily).toEqual([row]);
});
