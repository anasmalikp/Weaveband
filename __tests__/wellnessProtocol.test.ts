import { emptyHealthCache, mergeHistory } from '../healthSync';
import {
  deviceManifest,
  normalizeHealth,
  recordUtc,
} from '../wellnessProtocol';

const now = Date.parse('2026-12-11T12:00:00Z');
const time = {
  recordedAtUtc: '2026-12-10T08:00:00.000Z',
  timestampConfidence: 'phone-zone-at-receipt',
  utcOffsetMinutes: 330,
};
test('unknown hardware is not falsely marked absent; HRV and ECG units remain explicit', () => {
  const cache = emptyHealthCache('band');
  cache.capabilities = {
    hrv: true,
    ecg: true,
    oxygen: false,
    sdkVersion: '2.3.95.15',
  };
  const manifest = deviceManifest(cache, now);
  expect(manifest.hasGps).toBeNull();
  expect(manifest.hasSkinTemp).toBeNull();
  expect(manifest.hasSpo2).toBe(false);
  expect(manifest.hrvMetric).toBe('sdk-unspecified');
  expect(manifest.ecgAmplitudeUnit).toBe('adc');
});
test('UTC remains pinned when a replay arrives from another phone timezone', () => {
  const original = {
    ...time,
    date: '2026-12-10',
    clock: '13:30',
    values: { heartRate: 72 },
  };
  const replay = {
    ...original,
    recordedAtUtc: '2026-12-10T10:00:00.000Z',
    utcOffsetMinutes: 210,
  };
  const merged = mergeHistory([original], [replay]);
  expect(merged).toHaveLength(1);
  expect(recordUtc(merged[0])?.recordedAtUtc).toBe(time.recordedAtUtc);
  expect(recordUtc({ date: '2026-12-10', clock: '13:30' })).toBeUndefined();
});
test('normalization rejects artifacts, collapses overlapping callbacks and preserves raw ECG', () => {
  const cache = emptyHealthCache('band');
  cache.datasets.daily = [
    { ...time, values: { heartRate: 72, hrv: 42, oxygen: 98 } },
    { ...time, values: { heartRate: 72 } },
    {
      ...time,
      recordedAtUtc: '2026-12-10T08:05:00Z',
      values: { heartRate: 0 },
    },
    {
      ...time,
      recordedAtUtc: '2026-12-10T08:10:00Z',
      values: { heartRate: 221 },
    },
  ];
  const batch = normalizeHealth(
    cache,
    { ecg: { ...time, rawAdc: [1, 2147483647, -10], sampleRate: 512 } },
    now,
  );
  expect(batch.hrLogs).toHaveLength(1);
  expect(batch.hrvLogs?.[0]).toMatchObject({
    metric: 'sdk-unspecified',
    unit: 'sdk-unit',
  });
  expect(batch.ecgRecordings?.[0]).toMatchObject({
    rawAdc: [1, null, -10],
    microvoltGainVerified: false,
  });
  expect(batch.stepLogs).toBeUndefined();
});
test('sleep uses stable start identity when the end grows during a later sync', () => {
  const cache = emptyHealthCache('band');
  cache.datasets.sleep = [
    {
      ...time,
      startAtUtc: '2026-12-10T00:00:00Z',
      endAtUtc: '2026-12-10T08:00:00Z',
      totalMinutes: 450,
    },
  ];
  expect(normalizeHealth(cache, {}, now).sleepSessions?.[0].recordedAtUtc).toBe(
    '2026-12-10T00:00:00.000Z',
  );
});

test('a future sleep end or capture time never poisons an otherwise valid batch', () => {
  const cache = emptyHealthCache('band');
  cache.datasets.sleep = [
    {
      ...time,
      startAtUtc: '2026-12-11T08:00:00Z',
      endAtUtc: '2026-12-11T16:00:00Z',
      totalMinutes: 450,
    },
  ];
  cache.datasets.daily = [
    { ...time, values: { heartRate: 70 } },
    {
      ...time,
      recordedAtUtc: '2026-12-10T09:00:00Z',
      capturedAtUtc: '2026-12-12T09:00:00Z',
      values: { heartRate: 75 },
    },
  ];
  const batch = normalizeHealth(cache, {}, now);
  expect(batch.sleepSessions).toBeUndefined();
  expect(batch.hrLogs).toHaveLength(1);
  expect(batch.hrLogs?.[0].bpm).toBe(70);
});
