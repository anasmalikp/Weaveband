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
  ).toEqual({
    title: '75% of your step goal',
    detail: '2,000 steps to your saved 8,000-step goal.',
  });
  expect(
    healthInsights({ activity, goals: { steps: 5000, sleep: 480 } })[0].title,
  ).toBe('120% of your step goal');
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
  expect(insight.title).toBe('7h 30m in your latest main sleep');
  expect(insight.detail).toContain('30m shorter');
});
test('does not invent trends from one sleep or pulse reading', () => {
  const insight = healthInsights({ bpm: 72, samples: [72] });
  expect(insight[2].detail).toContain('single band reading');
  const invalid = healthInsights({
    bpm: 255,
    measurements: { oxygen: { oxygen: 255 } },
  });
  expect(invalid).toHaveLength(2);
});
test('pulse range ignores invalid samples', () => {
  const insight = healthInsights({
    bpm: 72,
    samples: [0, 70, 75, NaN, 255],
  })[2];
  expect(insight.detail).toContain('70 to 75 bpm');
});
