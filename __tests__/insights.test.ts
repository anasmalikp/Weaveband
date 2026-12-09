import { healthInsights } from '../insights';
import type { SleepReport } from '../sleep';

test('empty data produces next steps without fabricated health assessments', () => {
  const insights = healthInsights({});
  expect(insights.map(i => i.title)).toEqual([
    'Build your daily picture',
    'Understand your rest',
  ]);
  expect(JSON.stringify(insights)).not.toMatch(
    /normal|healthy|recovery score/i,
  );
});
test('uses the saved personal goal and allows progress above 100 percent', () => {
  const activity = { steps: 6000, distance: 4, calories: 200 };
  expect(
    healthInsights({ activity, goals: { steps: 8000, sleep: 480 } })[0],
  ).toMatchObject({ title: 'An active day for steps' });
  expect(
    healthInsights({ activity, goals: { steps: 5000, sleep: 480 } })[0].title,
  ).toBe('An active day for steps');
});
test('compares the longest session of each recorded day rather than a nap', () => {
  const records = [
    { dayOffset: 0, totalMinutes: 30 },
    { dayOffset: 0, totalMinutes: 450 },
    { dayOffset: 1, totalMinutes: 480 },
  ] as SleepReport['records'];
  const insight = healthInsights({
    sleep: { records, days: 2, truncated: false },
  })[1];
  expect(insight.title).toBe('Sleep duration is on track');
  expect(insight.detail).toContain('30m shorter');
});
test('does not invent trends from one sleep or pulse reading', () => {
  const insight = healthInsights({ bpm: 72, samples: [72] });
  expect(insight[2].detail).toContain('One reading is not a trend');
  const invalid = healthInsights({
    bpm: 255,
    measurements: { oxygen: { oxygen: 255 } },
  });
  expect(invalid).toHaveLength(2);
});

const now = new Date(2026, 11, 9, 18).getTime();
const points = (bpm: number, day = 0) =>
  [9, 11, 13, 15].map(hour => ({
    at: new Date(2026, 11, 9 - day, hour).getTime(),
    bpm,
    clock: `${hour}:00`,
  }));
const goals = { steps: 8000, sleep: 480 };
const activity = (steps: number) => ({ steps, distance: 0, calories: 0 });
const sleep = (minutes: number, dayOffset = 0) =>
  ({
    records: [{ dayOffset, totalMinutes: minutes }],
    days: 1,
    truncated: false,
  } as SleepReport);

test('combines current-day pulse coverage with movement, rather than treating a high pulse alone as exercise', () => {
  const heartPoints = [...points(80, 1), ...points(115)];
  const active = healthInsights({
    now,
    activity: activity(8500),
    goals,
    heartPoints,
  })[0];
  expect(active.title).toBe('An active day so far');
  expect(active.detail).toContain('115 bpm');
  const mismatch = healthInsights({
    now,
    activity: activity(500),
    goals,
    heartPoints,
  })[0];
  expect(mismatch.title).toBe('Low movement, higher pulse');
  expect(mismatch.detail).toContain('quiet, seated recheck');
});

test('describes low movement and lower synced pulse as a quieter day so far', () => {
  const insight = healthInsights({
    now,
    goals,
    activity: activity(500),
    heartPoints: [...points(80, 1), ...points(70)],
  })[0];
  expect(insight.title).toBe('A quieter day so far');
  expect(insight.detail).toContain('movement break');
});

test('does not use yesterday, future points, duplicate timestamps, or a short burst as a daily pulse average', () => {
  for (const heartPoints of [
    points(150, 1),
    points(150, -1),
    Array(5).fill(points(150)[0]),
    [1, 2, 3, 4].map(ms => ({ at: now - ms, bpm: 150, clock: '18:00' })),
  ]) {
    const insight = healthInsights({
      now,
      activity: activity(500),
      goals,
      heartPoints,
      samples: [140, 150, 160],
    })[0];
    expect(insight.title).toBe('Room for more movement');
    expect(insight.detail).not.toContain('average');
  }
});

test('old activity and pulse readings cannot describe today', () => {
  const result = healthInsights({
    now,
    activity: activity(9000),
    activityAt: now - 86400000,
    bpm: 120,
    pulseAt: now - 86400000,
    goals,
  });
  expect(result[0].title).toBe('Refresh today’s activity');
  expect(result).toHaveLength(2);
});

test('short main sleep gets guidance even if a saved sleep goal is too low', () => {
  const insight = healthInsights({
    age: 30,
    sleep: sleep(240),
    goals: { steps: 8000, sleep: 180 },
  })[1];
  expect(insight.title).toBe('Your main sleep looks short');
  expect(insight.detail).toContain('at least 7 hours');
  expect(insight.detail).toContain('wind-down');
});

test('sleep interpretation respects age, personal goals, incomplete nights, and old data', () => {
  expect(healthInsights({ age: 15, sleep: sleep(420) })[1].title).toBe(
    'Your main sleep looks short',
  );
  expect(healthInsights({ age: 30, sleep: sleep(420) })[1].title).toBe(
    'Sleep duration is on track',
  );
  expect(healthInsights({ age: 30, sleep: sleep(450), goals })[1].title).toBe(
    'Below your sleep goal',
  );
  expect(healthInsights({ sleep: sleep(45) })[1].title).toBe(
    'Only a short sleep session is synced',
  );
  expect(healthInsights({ sleep: sleep(240, 4) })[1].title).toBe(
    'Sync a more recent night',
  );
});
test('pulse range ignores invalid samples', () => {
  const insight = healthInsights({
    bpm: 72,
    samples: [0, 70, 75, NaN, 255],
  })[2];
  expect(insight.detail).toContain('70 to 75 bpm');
});
