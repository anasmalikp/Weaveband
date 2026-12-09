import { ecgData, ecgPreview, ecgClock } from '../ecg';

test('bounds samples, preserves missing signal, and excludes invalid measurements and diagnoses', () => {
  const data = ecgData({
    kind: 'ecg',
    sessionId: 7,
    samples: [1, 2147483647, NaN, null, -2],
    heartRate: 255,
    hrv: -1,
    sampleRate: 125,
    drawFrequency: 125,
    sampleEnd: 1000,
    progress: 200,
    diseaseRisk: 70,
  });
  expect(data?.samples).toEqual([1, null, null, null, -2]);
  expect(data?.progress).toBe(100);
  expect(data?.heartRate).toBeUndefined();
  expect(data?.hrv).toBeUndefined();
  expect(data).not.toHaveProperty('diseaseRisk');
  expect(data?.sampleRate).toBe(125);
  expect(data?.drawFrequency).toBe(125);
  expect(data?.sampleEnd).toBe(1000);
  expect(
    ecgData({ kind: 'ecg', samples: Array(2000).fill(1) })?.samples,
  ).toHaveLength(600);
  expect(ecgData({ kind: 'oxygen' })).toBeUndefined();
});

test('signal preview preserves peaks and gaps instead of generating a heartbeat', () => {
  const samples = Array<number | null>(600).fill(0);
  samples[50] = 100;
  samples[120] = -40;
  samples[250] = null;
  const preview = ecgPreview(samples);
  expect(preview.length).toBeLessThanOrEqual(180);
  expect(preview).toContain(100);
  expect(preview).toContain(-40);
  expect(preview).toContain(null);
  expect(ecgPreview([])).toEqual([]);
  expect(ecgPreview(Array(600).fill(7)).every(value => value === 7)).toBe(true);
  expect(ecgClock(65.9)).toBe('01:05');
});
