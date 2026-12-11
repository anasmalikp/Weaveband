import type { Capabilities, DeviceRecord } from './health';

export type RoutePoint = {
  latitude: number;
  longitude: number;
  minute: number;
  index: number;
  breakBefore: boolean;
  signal?: number;
  sportState?: number;
};
export function workoutRoute(record: DeviceRecord): RoutePoint[] {
  if (
    record.gpsFormat !== true ||
    record.hasGpsInfo === false ||
    !Array.isArray(record.route)
  )
    return [];
  let gap = true;
  return record.route.slice(0, 10000).flatMap(value => {
    if (!value || typeof value !== 'object') {
      gap = true;
      return [];
    }
    const point = value as RoutePoint;
    if (
      !Number.isFinite(point.latitude) ||
      !Number.isFinite(point.longitude) ||
      Math.abs(point.latitude) > 90 ||
      Math.abs(point.longitude) > 180 ||
      (point.latitude === 0 && point.longitude === 0) ||
      !Number.isInteger(point.minute) ||
      point.minute < 0 ||
      !Number.isInteger(point.index) ||
      point.index < 0
    ) {
      gap = true;
      return [];
    }
    const result = { ...point, breakBefore: gap || point.breakBefore === true };
    gap = false;
    return [result];
  });
}
export function workoutGpsSupport(
  caps: Capabilities,
  history?: DeviceRecord[],
): boolean | undefined {
  if (history?.some(record => record.gpsFormat === true)) return true;
  if (typeof caps.workoutGps === 'boolean') return caps.workoutGps;
  if (history?.length && history.every(record => record.gpsFormat === false))
    return false;
  return undefined;
}

export const activities = [
  {
    key: 'OUTDOOR_WALK',
    id: 2,
    title: 'Outdoor walk',
    subtitle: 'Find your everyday rhythm.',
    kind: 'walk',
    focus: ['distance', 'speed', 'heart', 'energy'],
    hint: 'Wear the band snugly. Choose a comfortable route and build your rhythm.',
    outdoor: true,
  },
  {
    key: 'OUTDOOR_RUNNING',
    id: 1,
    title: 'Outdoor run',
    subtitle: 'Make every kilometer count.',
    kind: 'run',
    focus: ['distance', 'speed', 'heart', 'energy'],
    hint: 'Start at an easy pace. GPS status appears when your band reports it.',
    outdoor: true,
  },
  {
    key: 'INDOOR_RUNNING',
    id: 3,
    title: 'Indoor run',
    subtitle: 'Your pace. Your space.',
    kind: 'run',
    focus: ['speed', 'distance', 'heart', 'energy'],
    hint: 'Give yourself room to move. Indoor distance is estimated by the band.',
    outdoor: false,
  },
  {
    key: 'OUTDOOR_RIDING',
    id: 7,
    title: 'Cycling',
    subtitle: 'Get into your flow.',
    kind: 'cycle',
    focus: ['speed', 'distance', 'heart', 'energy'],
    hint: 'Set up your session before riding. Keep your attention on the road.',
    outdoor: true,
  },
  {
    key: 'HIKE',
    id: 5,
    title: 'Hiking',
    subtitle: 'Take the scenic route.',
    kind: 'hike',
    focus: ['distance', 'speed', 'heart', 'energy'],
    hint: 'Check your route before setting out. Your band supplies the activity measurements.',
    outdoor: true,
  },
  {
    key: 'YOGA',
    id: 16,
    title: 'Yoga',
    subtitle: 'Slow down. Find balance.',
    kind: 'yoga',
    focus: ['heart', 'energy'],
    hint: 'Find a comfortable space. Let the timer track your practice while you focus on movement.',
    outdoor: false,
  },
  {
    key: 'FITNESS',
    id: 24,
    title: 'Fitness',
    subtitle: 'Show up for yourself.',
    kind: 'fitness',
    focus: ['energy', 'heart'],
    hint: 'Use this mode for general training. Reps and sets are not estimated by the app.',
    outdoor: false,
  },
] as const;
export type SportKey = (typeof activities)[number]['key'];
export type Activity = (typeof activities)[number];
export type WorkoutPhase = 'running' | 'paused' | 'finished' | 'idle';
export type WorkoutSession = {
  sport: SportKey;
  phase: WorkoutPhase;
  data: DeviceRecord;
  receivedAt: number;
  seconds: number;
  samples: Array<{ seconds: number; bpm: number }>;
};
export type WorkoutSummary = { title: string; phase: WorkoutPhase };
export const activityFor = (key: SportKey) =>
  activities.find(activity => activity.key === key)!;
export function sportKey(record: DeviceRecord): SportKey | undefined {
  return activities.find(
    activity =>
      activity.key === record.sportKey ||
      activity.key === record.sportType ||
      activity.id === record.sportType ||
      activity.id === record.sportModeType,
  )?.key;
}
export function numberField(record: DeviceRecord, ...keys: string[]) {
  for (const key of keys) {
    const n = record[key];
    if (
      typeof n === 'number' &&
      Number.isFinite(n) &&
      n >= 0 &&
      n !== 65535 &&
      n !== 0xffffffff
    )
      return n;
  }
  return undefined;
}
export function hasWorkoutTelemetry(record: DeviceRecord) {
  return [
    'sportDuration',
    'distance',
    'heartRate',
    'calories',
    'pace',
    'speed',
    'stepCount',
  ].some(key => numberField(record, key) !== undefined);
}
export function workoutPhase(record: DeviceRecord): WorkoutPhase | undefined {
  const state = record.runState;
  if (state === 'RUNNING' || state === 'RESUMING') return 'running';
  if (state === 'PAUSED') return 'paused';
  if (state === 'FINISHED') return 'finished';
  if (state === 'NOT_STARTED') return 'idle';
  if (record.oprateStauts === 'OPEN_SUCCESS') return 'running';
  if (record.oprateStauts === 'CLOSE_SUCCESS' || record.stopped === true)
    return 'finished';
  if (record.deviceStauts === 'DEVICE_HAD_START_BEFORE') return 'running';
  if (record.deviceStauts === 'DEVICE_FREE') return 'idle';
  return undefined;
}
export function elapsedSeconds(session: WorkoutSession, now = Date.now()) {
  // The session clock advances locally between confirmed device updates.
  return (
    session.seconds +
    (session.phase === 'running'
      ? Math.max(0, (now - session.receivedAt) / 1000)
      : 0)
  );
}
export function workoutClock(seconds?: number) {
  if (seconds === undefined) return '—';
  const n = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(n / 3600)).padStart(2, '0')}:${String(
    Math.floor(n / 60) % 60,
  ).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}
export function recordedSeconds(record: DeviceRecord) {
  const time = numberField(record, 'sportTime');
  return time ? time : numberField(record, 'sportDuration') ?? time;
}
export function applyWorkoutReport(
  previous: WorkoutSession | undefined,
  record: DeviceRecord,
  fallback: SportKey,
  now: number,
  confirmedControl?: string,
): WorkoutSession | undefined {
  const sport = sportKey(record) ?? fallback;
  const phase =
    workoutPhase(record) ??
    (confirmedControl === 'START' || confirmedControl === 'RESUME'
      ? 'running'
      : confirmedControl === 'PAUSE'
      ? 'paused'
      : confirmedControl === 'STOP'
      ? 'finished'
      : previous?.phase);
  if (!phase) return previous;
  // An acknowledgment cannot resurrect a session ended by a newer device report.
  const reset =
    phase === 'idle' ||
    (phase === 'running' && previous?.phase === 'finished') ||
    sport !== previous?.sport ||
    (confirmedControl === 'START' && previous?.phase !== 'running');
  const data = reset ? { ...record } : { ...previous?.data, ...record };
  const seconds =
    numberField(record, 'sportDuration', 'sportTime') ??
    (reset || !previous ? 0 : elapsedSeconds(previous, now));
  const bpm = numberField(record, 'heartRate');
  const samples = reset ? [] : [...(previous?.samples ?? [])];
  if (bpm && bpm <= 254 && samples.at(-1)?.seconds !== seconds)
    samples.push({ seconds, bpm });
  return {
    sport,
    phase,
    data,
    seconds,
    receivedAt: now,
    samples: samples.slice(-90),
  };
}

export type WorkoutMetric = {
  key: string;
  label: string;
  value: string;
  unit: string;
};
/** Live protocol: meters, calories, seconds/km, meters/hour. GPS history uses meters/calories. */
export function workoutMetrics(
  record: DeviceRecord,
  live: boolean,
): WorkoutMetric[] {
  const duration = live
    ? numberField(record, 'sportDuration', 'sportTime')
    : recordedSeconds(record);
  const meters =
    live || record.gpsFormat === true
      ? numberField(record, 'distance')
      : undefined;
  const calories =
    live || record.gpsFormat === true
      ? numberField(record, 'calories')
      : undefined;
  const kcal =
    calories === undefined ? numberField(record, 'kcals') : calories / 1000;
  const average = numberField(record, 'avgHeartRate');
  const heart = live
    ? numberField(record, 'heartRate')
    : average && average <= 254
    ? average
    : numberField(record, 'averRate');
  const directSpeed = live ? numberField(record, 'speed') : undefined;
  const paceParts =
    !live && typeof record.peisuFormat === 'string'
      ? record.peisuFormat.match(/^(\d{1,2}):([0-5]\d)$/)
      : undefined;
  const pace = live
    ? numberField(record, 'pace')
    : paceParts
    ? Number(paceParts[1]) * 60 + Number(paceParts[2])
    : undefined;
  const speed = live
    ? directSpeed && directSpeed > 0
      ? directSpeed
      : pace && pace > 0
      ? 3600000 / pace
      : directSpeed
    : meters !== undefined && duration
    ? (meters / duration) * 3600
    : pace && pace > 0
    ? 3600000 / pace
    : undefined;
  const steps = numberField(record, 'stepCount');
  return [
    {
      key: 'duration',
      label: 'Duration',
      value: workoutClock(duration),
      unit: '',
    },
    {
      key: 'distance',
      label: 'Distance',
      value: meters === undefined ? '—' : (meters / 1000).toFixed(2),
      unit: 'km',
    },
    {
      key: 'energy',
      label: 'Energy',
      value: kcal === undefined ? '—' : kcal.toFixed(1),
      unit: 'kcal',
    },
    {
      key: 'heart',
      label: live ? 'Heart rate' : 'Average heart rate',
      value: heart && heart <= 254 ? String(Math.round(heart)) : '—',
      unit: 'bpm',
    },
    {
      key: 'speed',
      label: live ? 'Speed' : 'Average speed',
      value: speed === undefined ? '—' : (speed / 1000).toFixed(1),
      unit: 'km/h',
    },
    {
      key: 'steps',
      label: 'Steps',
      value: steps === undefined ? '—' : Math.round(steps).toLocaleString(),
      unit: 'steps',
    },
  ];
}
