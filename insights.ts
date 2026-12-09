import { readings, type DeviceRecord } from './health';
import { formatDuration, type SleepReport } from './sleep';

export type HealthInsight = { title: string; detail: string };
export type Goals = { steps: number; sleep: number };
type Input = {
  activity?: { steps: number; distance: number; calories: number };
  bpm?: number;
  samples?: number[];
  sleep?: SleepReport;
  goals?: Goals;
  measurements?: Record<string, DeviceRecord>;
};

/** Descriptive observations only: no clinical thresholds, diagnoses, or invented scores. */
export function healthInsights(input: Input): HealthInsight[] {
  const result: HealthInsight[] = [];
  if (input.activity && Number.isFinite(input.activity.steps)) {
    const steps = Math.max(0, input.activity.steps);
    if (input.goals && input.goals.steps > 0) {
      const percent = Math.round((steps / input.goals.steps) * 100);
      const remaining = Math.max(0, input.goals.steps - steps);
      result.push({
        title: `${percent}% of your step goal`,
        detail: remaining
          ? `${remaining.toLocaleString()} steps to your saved ${input.goals.steps.toLocaleString()}-step goal.`
          : `You've reached your saved ${input.goals.steps.toLocaleString()}-step goal today.`,
      });
    } else {
      result.push({
        title: `${steps.toLocaleString()} steps today`,
        detail:
          'Set a personal step goal in Settings to see your daily progress here.',
      });
    }
  } else
    result.push({
      title: 'Build your daily picture',
      detail:
        'Connect your band and refresh your stats to see activity insights.',
    });

  // Use the longest session on each recorded day, rather than comparing a nap to a night.
  const nights = new Map<number, number>();
  for (const record of input.sleep?.records ?? []) {
    if (record.totalMinutes > 0 && Number.isFinite(record.totalMinutes))
      nights.set(
        record.dayOffset,
        Math.max(nights.get(record.dayOffset) ?? 0, record.totalMinutes),
      );
  }
  const days = [...nights.entries()].sort((a, b) => a[0] - b[0]);
  if (days.length) {
    const latest = days[0][1];
    let detail =
      days.length > 1
        ? latest === days[1][1]
          ? 'The same duration as the previous recorded day’s longest sleep session.'
          : `${formatDuration(Math.abs(latest - days[1][1]))} ${
              latest > days[1][1] ? 'longer' : 'shorter'
            } than the previous recorded day’s longest sleep session.`
        : 'This is your longest session on the latest recorded day. Sync more days to compare.';
    if (input.goals?.sleep)
      detail += ` Your saved sleep goal is ${formatDuration(
        input.goals.sleep,
      )}.`;
    result.push({
      title: `${formatDuration(latest)} in your latest main sleep`,
      detail,
    });
  } else
    result.push({
      title: 'Understand your rest',
      detail:
        'Open Health and sync sleep records to compare your recorded sleep sessions.',
    });

  if (
    input.bpm &&
    Number.isFinite(input.bpm) &&
    input.bpm > 0 &&
    input.bpm < 255
  ) {
    const samples = (input.samples ?? []).filter(
      n => Number.isFinite(n) && n > 0 && n < 255,
    );
    result.push({
      title: `Latest pulse: ${input.bpm} bpm`,
      detail:
        samples.length > 1
          ? `Received readings ranged from ${Math.min(
              ...samples,
            )} to ${Math.max(
              ...samples,
            )} bpm during this measurement. This is not a resting-heart-rate assessment.`
          : 'A single band reading. More measurements are needed to describe a trend.',
    });
  }
  for (const record of Object.values(input.measurements ?? {}).slice(-2)) {
    const values = readings(record);
    if (values.length)
      result.push({
        title: `Latest ${values[0].label.toLowerCase()}: ${values[0].value}`,
        detail:
          'Reported by your band during this connection. A single reading does not establish a health trend.',
      });
  }
  return result;
}
