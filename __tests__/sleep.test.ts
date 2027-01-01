import {
  formatDuration,
  sortSleepRecords,
  sleepSegments,
  sleepWindowMinutes,
  sleepPeriodData,
  sleepScore,
  type SleepRecord,
} from '../sleep';

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 11, 9, 12) });
});
afterEach(() => jest.useRealTimers());
test('formats sleep minutes without treating minutes as decimal hours', () => {
  expect(formatDuration(450)).toBe('7h 30m');
  expect(formatDuration(30)).toBe('30m');
  expect(formatDuration(0)).toBe('0m');
});

const sleepRecord = (overrides: Partial<SleepRecord> = {}): SleepRecord => ({
  id: 'night',
  date: '2026-12-09',
  dayOffset: 0,
  start: '23:10',
  end: '07:00',
  totalMinutes: 450,
  deepMinutes: 120,
  lightMinutes: 300,
  wakeCount: 2,
  quality: 4,
  ...overrides,
});

test('decodes precision stages and combines contiguous awake and restless samples', () => {
  expect(
    sleepSegments(sleepRecord({ stageLine: '001122344', stageSeconds: 60 })),
  ).toEqual([
    { stage: 'deep', start: 0, minutes: 2 },
    { stage: 'light', start: 2, minutes: 2 },
    { stage: 'rem', start: 4, minutes: 2 },
    { stage: 'awake', start: 6, minutes: 3 },
  ]);
});

test('uses the separate standard stage mapping without inventing REM', () => {
  expect(
    sleepSegments(
      sleepRecord({
        stageLine: '201112',
        stageSeconds: 300,
        stageFormat: 'standard',
      }),
    ),
  ).toEqual([
    { stage: 'awake', start: 0, minutes: 5 },
    { stage: 'light', start: 5, minutes: 5 },
    { stage: 'deep', start: 10, minutes: 15 },
    { stage: 'awake', start: 25, minutes: 5 },
  ]);
  expect(sleepSegments(sleepRecord())).toEqual([]);
  expect(
    sleepSegments(sleepRecord({ stageLine: '12X', stageSeconds: 60 })),
  ).toEqual([]);
});

test('calculates an overnight window and leaves missing or invalid clocks unreported', () => {
  expect(sleepWindowMinutes(sleepRecord())).toBe(470);
  expect(sleepWindowMinutes(sleepRecord({ start: null }))).toBeUndefined();
  expect(sleepWindowMinutes(sleepRecord({ end: '25:00' }))).toBeUndefined();
});

test('weekly totals combine sessions on a date and preserve missing days', () => {
  const buckets = sleepPeriodData(
    [
      sleepRecord(),
      sleepRecord({ id: 'nap', totalMinutes: 30 }),
      sleepRecord({ id: 'previous', date: '2026-12-07', totalMinutes: 400 }),
    ],
    'W',
  );
  expect(buckets).toHaveLength(7);
  expect(buckets.at(-1)?.minutes).toBe(480);
  expect(buckets.at(-2)?.minutes).toBeUndefined();
  expect(buckets.at(-3)?.minutes).toBe(400);
});

test('weekly totals include naps and preserve missing dates across a year boundary', () => {
  jest.setSystemTime(new Date(2026, 0, 3, 12));
  const buckets = sleepPeriodData(
    [
      sleepRecord({ date: '2026-01-03' }),
      sleepRecord({ id: 'nap', date: '2026-01-03', totalMinutes: 30 }),
      sleepRecord({ id: 'other', date: '2026-01-02', totalMinutes: 400 }),
    ],
    'W',
  );
  expect(buckets[0].key).toBe('2025-12-28');
  expect(buckets.at(-1)?.minutes).toBe(480);
  expect(buckets.at(-2)?.minutes).toBe(400);
  expect(buckets.at(-1)?.days).toBe(1);
  expect(buckets[0].minutes).toBeUndefined();
});
test('keeps separate sessions on the same day, newest first', () => {
  const sessions = [
    { id: 'yesterday', dayOffset: 1, start: '23:00' },
    { id: 'night', dayOffset: 0, start: '00:10' },
    { id: 'nap', dayOffset: 0, start: '14:00' },
  ] as SleepRecord[];
  expect(sortSleepRecords(sessions).map(record => record.id)).toEqual([
    'nap',
    'night',
    'yesterday',
  ]);
  expect(sessions[0].id).toBe('yesterday');
});

test('computes sleep score from duration, deep ratio, awakenings, and band quality', () => {
  expect(sleepScore(undefined)).toBeUndefined();
  expect(sleepScore(sleepRecord({ totalMinutes: 0 }))).toBeUndefined();
  const optimal = sleepScore(
    sleepRecord({
      totalMinutes: 480,
      deepMinutes: 110,
      wakeCount: 0,
      quality: 5,
    }),
    480,
  );
  expect(optimal?.score).toBe(100);
  expect(optimal?.label).toBe('Optimal');

  const low = sleepScore(
    sleepRecord({
      totalMinutes: 180,
      deepMinutes: 10,
      wakeCount: 5,
      quality: 1,
    }),
    480,
  );
  expect(low?.score).toBeLessThan(50);
  expect(low?.label).toBe('Low');
});
