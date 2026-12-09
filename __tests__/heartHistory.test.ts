import {
  heartPointAtPosition,
  monitoringLabel,
  savedHeartPoints,
} from '../heartHistory';

test('selects the nearest actual timestamp across gaps and clamps to chart edges', () => {
  const points = [
    { at: 0, bpm: 65, clock: '00:00' },
    { at: 60000, bpm: 72, clock: '00:01' },
    { at: 600000, bpm: 80, clock: '00:10' },
  ];
  expect(heartPointAtPosition(points, -100, 316)).toBe(points[0]);
  expect(heartPointAtPosition(points, 158, 316)).toBe(points[1]);
  expect(heartPointAtPosition(points, 400, 316)).toBe(points[2]);
  expect(heartPointAtPosition([points[1]], 100, 316)).toBe(points[1]);
  expect(heartPointAtPosition([], 0, 316)).toBeUndefined();
  expect(heartPointAtPosition(points, 20, 0)).toBeUndefined();
  expect(heartPointAtPosition(points, NaN, 316)).toBeUndefined();
});

test('orders and deduplicates saved readings without inventing timestamps', () => {
  const records = savedHeartPoints([
    { date: '2026-12-08', clock: '12:10:00', values: { heartRate: 75 } },
    { date: '2026-12-08', clock: '12:00:00', values: { heartRate: 70 } },
    { date: '2026-12-08', clock: '12:00:00', values: { heartRate: 72 } },
    { date: '2026-12-08', clock: '12:20:00', values: { heartRate: 255 } },
    { date: '2026-12-08', clock: '12:25:00', values: { heartRate: 0 } },
    { date: '2026-02-30', clock: '12:30:00', values: { heartRate: 80 } },
    { values: { heartRate: 80 } },
  ]);
  expect(records.map(record => [record.clock, record.bpm])).toEqual([
    ['12:00', 72],
    ['12:10', 75],
  ]);
});
test('does not guess a monitoring interval or claim disabled monitoring is on', () => {
  expect(monitoringLabel()).toBe('Monitoring interval not reported');
  expect(monitoringLabel({ switchOpen: false, measureInterval: 10 })).toBe(
    'Automatic monitoring is off',
  );
  expect(monitoringLabel({ switchOpen: true, measureInterval: 10 })).toBe(
    'Automatic monitoring · every 10 minutes',
  );
});
