import {
  applyWorkoutReport,
  elapsedSeconds,
  workoutMetrics,
  workoutPhase,
} from '../workouts';

test('formats live protocol units without mixing calories and kilocalories', () => {
  const metrics = workoutMetrics(
    {
      distance: 1500,
      calories: 12500,
      pace: 330,
      speed: 12000,
      heartRate: 128,
    },
    true,
  );
  const value = (key: string) =>
    metrics.find(metric => metric.key === key)?.value;
  expect(value('distance')).toBe('1.50');
  expect(value('energy')).toBe('12.5');
  expect(value('pace')).toBe('5:30');
  expect(value('speed')).toBe('12.0');
  expect(value('heart')).toBe('128');
});
test('uses recorded GPS totals for summaries and omits unverified legacy distance units', () => {
  const gps = workoutMetrics(
    {
      gpsFormat: true,
      distance: 6000,
      calories: 150000,
      sportTime: 1800,
      sportDuration: 0,
      avgHeartRate: 0,
      averRate: 120,
    },
    false,
  );
  expect(gps.find(metric => metric.key === 'speed')?.value).toBe('12.0');
  expect(gps.find(metric => metric.key === 'pace')?.value).toBe('5:00');
  expect(gps.find(metric => metric.key === 'energy')?.value).toBe('150.0');
  const legacy = workoutMetrics(
    { distance: 5, kcals: 150, averRate: 255 },
    false,
  );
  expect(legacy.find(metric => metric.key === 'distance')?.value).toBe('—');
  expect(legacy.find(metric => metric.key === 'heart')?.value).toBe('—');
});
test('pauses the elapsed clock and advances locally between band reports', () => {
  const running = applyWorkoutReport(
    undefined,
    { control: 'START' },
    'OUTDOOR_WALK',
    1000,
    'START',
  )!;
  expect(elapsedSeconds(running, 11000)).toBe(10);
  expect(elapsedSeconds(running, 100000)).toBe(99);
  const paused = applyWorkoutReport(
    running,
    { control: 'PAUSE' },
    'OUTDOOR_WALK',
    11000,
    'PAUSE',
  )!;
  expect(elapsedSeconds(paused, 61000)).toBe(10);
  const resumed = applyWorkoutReport(
    paused,
    { control: 'RESUME' },
    'OUTDOOR_WALK',
    61000,
    'RESUME',
  )!;
  expect(elapsedSeconds(resumed, 66000)).toBe(15);
});
test('device run-state overrides command acknowledgments and new sessions clear old data', () => {
  expect(workoutPhase({ runState: 'NOT_STARTED', control: 'START' })).toBe(
    'idle',
  );
  const ended = applyWorkoutReport(
    undefined,
    {
      runState: 'FINISHED',
      sportDuration: 500,
      distance: 3000,
      heartRate: 130,
    },
    'OUTDOOR_WALK',
    1000,
  )!;
  const started = applyWorkoutReport(
    ended,
    { control: 'START' },
    'OUTDOOR_WALK',
    10000,
    'START',
  )!;
  expect(started.seconds).toBe(0);
  expect(started.data.distance).toBeUndefined();
  expect(started.samples).toEqual([]);
});
