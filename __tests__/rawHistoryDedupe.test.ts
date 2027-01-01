import { AcknowledgedRawHistory, fingerprint } from '../rawHistoryDedupe';
import type { RawSyncUploadPayload } from '../valdusSync';
const workout = {
  startTime: '2026-12-10T08:00:00Z',
  endTime: '2026-12-10T08:30:00Z',
  avgHeartRateBpm: 120,
};

test('fingerprints match standard UTF-8 SHA-256 for Unicode workout names', () => {
  const { createHash } = require('node:crypto');
  const record = { startTime: workout.startTime, sportType: '瑜伽 🏃 \ud800' };
  const canonical = {
    sportType: record.sportType,
    startTime: record.startTime,
  };
  const expected = createHash('sha256')
    .update(JSON.stringify(canonical), 'utf8')
    .digest('hex');
  expect(fingerprint(record)).toBe(expected);
  expect(fingerprint({ ...record, sportType: '瑜伽 🏃' })).not.toBe(expected);
});
const payload: RawSyncUploadPayload = {
  deviceId: 'AA:BB:CC:DD:EE:FF',
  deviceModel: 'vigor',
  firmware: '1',
  syncTimestamp: '2026-12-10T10:00:00Z',
  originBlocks: [],
  sleepIntervals: [],
  gpsWorkouts: [workout],
  sportSessions: [workout],
  ecgSpotChecks: [],
};
test('only acknowledged identical workouts and manifests are omitted', () => {
  const cache = new AcknowledgedRawHistory();
  expect(cache.prepare(payload).payload.gpsWorkouts).toEqual([workout]);
  cache.acknowledge(payload);
  for (let i = 0; i < 30; i++) {
    const prepared = cache.prepare({
      ...payload,
      syncTimestamp: new Date(
        Date.parse(payload.syncTimestamp) + i * 1000,
      ).toISOString(),
    });
    expect(prepared.payload.gpsWorkouts).toEqual([]);
    expect(prepared.payload.sportSessions).toEqual([]);
    expect(prepared.unchanged).toBe(true);
  }
});
test('new readings, corrected old workouts, firmware and device changes survive', () => {
  const cache = new AcknowledgedRawHistory();
  cache.acknowledge(payload);
  const corrected = {
    ...workout,
    avgHeartRateBpm: 130,
    route: [{ latitude: 25, longitude: 51 }],
  };
  expect(
    cache.prepare({ ...payload, gpsWorkouts: [corrected] }).payload.gpsWorkouts,
  ).toEqual([corrected]);
  const fresh = cache.prepare({
    ...payload,
    originBlocks: [{ timestamp: '2026-12-10T10:05:00Z', heartRateBpm: 75 }],
  });
  expect(fresh.unchanged).toBe(false);
  expect(fresh.payload.originBlocks).toHaveLength(1);
  expect(fresh.payload.gpsWorkouts).toEqual([]);
  for (const changed of [
    { ...payload, firmware: '2' },
    { ...payload, deviceId: '00:11:22:33:44:55' },
  ])
    expect(cache.prepare(changed).payload.gpsWorkouts).toEqual([workout]);
  expect(
    cache.prepare({
      ...payload,
      gpsWorkouts: [],
      sportSessions: [],
      deviceCapabilities: { hasGps: false },
    }).unchanged,
  ).toBe(false);
});
test('purge, account restart and bounded eviction safely replay workouts', () => {
  const cache = new AcknowledgedRawHistory();
  cache.acknowledge(payload);
  cache.forget(payload.deviceId.toLowerCase());
  expect(cache.prepare(payload).payload.gpsWorkouts).toHaveLength(1);
  expect(new AcknowledgedRawHistory().prepare(payload).unchanged).toBe(false);
  for (let i = 0; i < 300; i++)
    cache.acknowledge({
      ...payload,
      gpsWorkouts: [{ ...workout, startTime: String(i) }],
      sportSessions: [],
    });
  expect(cache.prepare(payload).payload.gpsWorkouts).toHaveLength(1);
});
test('large routes use small fingerprints and do not need repeated uploads', () => {
  const large = {
    ...payload,
    sportSessions: [],
    gpsWorkouts: [
      { ...workout, route: Array(10000).fill({ latitude: 25, longitude: 51 }) },
    ],
  };
  const cache = new AcknowledgedRawHistory();
  cache.acknowledge(large);
  expect(cache.prepare(large).payload.gpsWorkouts).toHaveLength(0);
});
