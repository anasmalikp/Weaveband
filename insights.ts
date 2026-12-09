import { readings, type DeviceRecord } from './health';
import { formatDuration, type SleepReport } from './sleep';
import { heartRateCategory, validPulse, type HeartContext } from './heartRate';
import type { HeartPoint } from './heartHistory';

export type HealthInsight = { title: string; detail: string };
export type Goals = { steps: number; sleep: number };
type Input = {
  activity?: { steps: number; distance: number; calories: number };
  bpm?: number;
  samples?: number[];
  sleep?: SleepReport;
  goals?: Goals;
  measurements?: Record<string, DeviceRecord>;
  heartPoints?: HeartPoint[];
  heartContext?: HeartContext;
  age?: number;
  pulseAt?: number;
  activityAt?: number;
  now?: number;
};

const sameDay = (a: number, b: number) =>
  new Date(a).toDateString() === new Date(b).toDateString();
function pulseTrend(points: HeartPoint[], now: number, today: boolean) {
  const unique = new Map<number, number>();
  for (const point of points) {
    if (
      validPulse(point.bpm) &&
      Number.isFinite(point.at) &&
      point.at <= now &&
      point.at >= now - 7 * 86400000 &&
      sameDay(point.at, now) === today
    )
      unique.set(point.at, point.bpm);
  }
  const dates = [...unique.keys()];
  // A burst of manual samples is not a day-level trend.
  if (unique.size < 4 || Math.max(...dates) - Math.min(...dates) < 2 * 3600000)
    return undefined;
  return (
    [...unique.values()].reduce((sum, value) => sum + value, 0) / unique.size
  );
}

function activityInsight(input: Input, now: number): HealthInsight {
  if (
    !input.activity ||
    !Number.isFinite(input.activity.steps) ||
    input.activity.steps < 0
  )
    return {
      title: 'Build your daily picture',
      detail:
        'Connect your band and refresh your stats to see activity insights.',
    };
  if (
    input.activityAt !== undefined &&
    (!Number.isFinite(input.activityAt) ||
      input.activityAt > now ||
      !sameDay(input.activityAt, now))
  )
    return {
      title: 'Refresh today’s activity',
      detail:
        'Your last step sync is from another day. Refresh before judging today’s pace.',
    };
  const goal = input.goals?.steps;
  if (!goal || !Number.isFinite(goal) || goal <= 0)
    return {
      title: 'Give your movement a personal target',
      detail:
        'Set a step goal in Settings so your daily activity can be put in context. Short movement breaks can help you build a consistent routine.',
    };
  const steps = input.activity.steps;
  const progress = steps / goal;
  const average = pulseTrend(input.heartPoints ?? [], now, true);
  const baseline = pulseTrend(input.heartPoints ?? [], now, false);
  const adultReference = !(
    typeof input.age === 'number' &&
    Number.isFinite(input.age) &&
    input.age > 0 &&
    input.age < 18
  );
  const raised =
    average !== undefined &&
    ((baseline !== undefined && average >= baseline + 10) ||
      (adultReference && average > 100));
  const evidence =
    average === undefined
      ? ''
      : ` The average of today’s synced pulse readings is ${Math.round(
          average,
        )} bpm${
          baseline === undefined
            ? ''
            : `, compared with ${Math.round(
                baseline,
              )} bpm in recent synced readings`
        }.`;
  if (progress >= 0.75)
    return {
      title: raised ? 'An active day so far' : 'An active day for steps',
      detail: `${steps.toLocaleString()} steps puts you ${
        progress >= 1 ? 'at or beyond' : 'close to'
      } your personal goal.${evidence} Keep a comfortable pace and make time to wind down later.`,
    };
  if (progress < 0.25 && raised)
    return {
      title: 'Low movement, higher pulse',
      detail: `Few steps are recorded, but your synced pulse is higher.${evidence} Don’t count this as exercise from pulse alone; try a quiet, seated recheck.`,
    };
  if (progress < 0.25)
    return {
      title:
        average === undefined
          ? 'Room for more movement'
          : new Date(now).getHours() < 12
          ? 'A quiet start to the day'
          : 'A quieter day so far',
      detail: `Movement is low relative to your saved step goal.${evidence} If you’ve been sitting, a comfortable walk or a short movement break can help. Keep your band on so missing wear time doesn’t look like inactivity.`,
    };
  return {
    title: 'Building a steady day',
    detail: `You’re making progress toward your step goal. Spread comfortable movement through the day rather than leaving it all to one session.${evidence}`,
  };
}

/** Explain the available evidence; never infer rest/exercise or diagnose from pulse alone. */
export function healthInsights(input: Input): HealthInsight[] {
  const now = input.now ?? Date.now();
  const result: HealthInsight[] = [activityInsight(input, now)];

  // Use the longest session on each recorded day, rather than comparing a nap to a night.
  const nights = new Map<number, number>();
  for (const record of input.sleep?.records ?? []) {
    if (
      record.totalMinutes > 0 &&
      record.totalMinutes <= 1440 &&
      Number.isFinite(record.totalMinutes) &&
      Number.isInteger(record.dayOffset) &&
      record.dayOffset >= 0
    )
      nights.set(
        record.dayOffset,
        Math.max(nights.get(record.dayOffset) ?? 0, record.totalMinutes),
      );
  }
  const days = [...nights.entries()].sort((a, b) => a[0] - b[0]);
  if (days.length) {
    const latest = days[0][1];
    const minimum =
      input.age !== undefined && input.age > 0 && input.age < 6
        ? undefined
        : input.age !== undefined && input.age >= 6 && input.age < 13
        ? 540
        : input.age !== undefined && input.age >= 13 && input.age < 18
        ? 480
        : 420;
    const reference =
      minimum === 540
        ? 'General guidance for ages 6–12 is 9–12 hours daily.'
        : minimum === 480
        ? 'General guidance for teenagers is 8–10 hours daily.'
        : minimum === 420
        ? 'General adult guidance is at least 7 hours of sleep daily.'
        : '';
    const goal = input.goals?.sleep;
    let title = 'Sleep duration is on track';
    let advice =
      'Enough recorded sleep time is a useful foundation. A consistent bedtime and wake time can help you keep that rhythm; duration alone does not describe sleep quality.';
    if (latest <= 120) {
      title = 'Only a short sleep session is synced';
      advice =
        'This may be a nap or an incomplete night. Sync your full main sleep before judging whether you slept enough.';
    } else if (minimum && latest < minimum) {
      title = 'Your main sleep looks short';
      advice = `${reference} Include naps when considering your daily total. If this was your full sleep, allow more time tonight and try a consistent wind-down time.`;
    } else if (goal && Number.isFinite(goal) && latest < goal) {
      title = 'Below your sleep goal';
      advice =
        'Your main session is shorter than your saved target. Bringing bedtime forward can help you make more room for rest.';
    } else if (!minimum) {
      title = 'Use an age-appropriate sleep goal';
      advice =
        'Adult sleep guidance is not applied to this age. Set an age-appropriate target for useful sleep context.';
    }
    if (days[0][0] > 1) {
      title = 'Sync a more recent night';
      advice = `This session is from ${days[0][0]} days ago. Refresh sleep before judging your current rest.`;
    }
    let detail =
      `Your latest main sleep was ${formatDuration(latest)}. ${advice} ` +
      (days.length > 1
        ? latest === days[1][1]
          ? 'The same duration as the previous recorded day’s longest sleep session.'
          : `${formatDuration(Math.abs(latest - days[1][1]))} ${
              latest > days[1][1] ? 'longer' : 'shorter'
            } than the previous recorded day’s longest sleep session.`
        : '');
    if (input.goals?.sleep)
      detail += ` Your saved sleep goal is ${formatDuration(
        input.goals.sleep,
      )}.`;
    result.push({
      title,
      detail,
    });
  } else
    result.push({
      title: 'Understand your rest',
      detail:
        'Open Health and sync sleep records to compare your recorded sleep sessions.',
    });

  if (
    validPulse(input.bpm) &&
    (input.pulseAt === undefined ||
      (input.pulseAt <= now && sameDay(input.pulseAt, now)))
  ) {
    const samples = (input.samples ?? []).filter(validPulse);
    const category = heartRateCategory(
      input.bpm,
      input.heartContext,
      input.age,
    )!;
    result.push({
      title: category.label,
      detail:
        category.detail +
        (samples.length > 1
          ? ` This check ranged from ${Math.min(...samples)} to ${Math.max(
              ...samples,
            )} bpm.`
          : ' One reading is not a trend; compare a few checks in the same conditions.'),
    });
  }
  const seenMetrics = new Set<string>();
  for (const record of Object.values(input.measurements ?? {}).slice(-2)) {
    const values = readings(record);
    if (values.length && !seenMetrics.has(values[0].label)) {
      seenMetrics.add(values[0].label);
      result.push({
        title: `Put ${values[0].label.toLowerCase()} in context`,
        detail: `Your latest band value is ${values[0].value}. Compare repeated readings taken in similar conditions rather than judging a single change. Check the fit and keep still when repeating a measurement.`,
      });
    }
  }
  return result;
}
