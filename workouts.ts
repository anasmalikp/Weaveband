import { workoutCatalog, type SportKey } from './workoutCatalog';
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

export type { SportKey } from './workoutCatalog';
export const activities = workoutCatalog.map(entry => ({
  ...entry,
  subtitle: entry.category + ' workout',
  kind: (entry.profile === 'foot'
    ? entry.key.includes('WALK')
      ? 'walk'
      : 'run'
    : entry.profile === 'cycle'
    ? 'cycle'
    : entry.profile === 'mind'
    ? 'yoga'
    : 'fitness') as 'walk' | 'run' | 'cycle' | 'yoga' | 'fitness',
  focus:
    entry.profile === 'foot' || entry.profile === 'cycle'
      ? ['distance', 'speed', 'heart', 'energy']
      : ['heart', 'energy'],
  hint: 'Wear your band snugly. Start when you are ready.',
}));
export type Activity = (typeof activities)[number];
export function availableActivities(caps: Capabilities): Activity[] {
  const canChoose =
    caps.workoutControl === true ||
    (caps.legacyWorkoutControl === true && caps.multipleSportModes !== false);
  const common: SportKey[] = [
    'FITNESS',
    'OUTDOOR_WALK',
    'OUTDOOR_RUNNING',
    'OUTDOOR_RIDING',
    'INDOOR_RUNNING',
    'YOGA',
    'HIKE',
  ];
  return activities
    .filter(
      activity =>
        (!activity.water || caps.waterWorkouts === true) &&
        (canChoose || activity.key === 'FITNESS'),
    )
    .sort((a, b) => {
      const first = common.indexOf(a.key),
        second = common.indexOf(b.key);
      return (
        (first < 0 ? 99 : first) - (second < 0 ? 99 : second) ||
        a.title.localeCompare(b.title)
      );
    });
}
export function filterActivities(
  list: readonly Activity[],
  query: string,
  category: string,
  favourites: readonly SportKey[],
): Activity[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter(
    activity =>
      (category === 'All' ||
        (category === 'Favourites'
          ? favourites.includes(activity.key)
          : activity.category === category)) &&
      terms.every(term =>
        (
          activity.title +
          ' ' +
          activity.category +
          ' ' +
          activity.key.replace(/_/g, ' ') +
          (activity.category === 'Strength' ? ' gym weights lifting' : '') +
          (activity.profile === 'cycle' ? ' bike cycling' : '')
        )
          .toLowerCase()
          .includes(term),
      ),
  );
}
export type WorkoutPhase = 'running' | 'paused' | 'finished' | 'idle';
export type WorkoutSession = {
  sport: SportKey;
  phase: WorkoutPhase;
  data: DeviceRecord;
  receivedAt: number;
  telemetryAt?: number;
  movementSamples?: Array<{ at: number; steps: number }>;
  seconds: number;
  samples: Array<{ seconds: number; bpm: number }>;
  heartTotals?: { sum: number; count: number; max: number };
  route?: RoutePoint[];
  gpsDistanceMeters?: number;
  gpsSpeedKmh?: number;
  lastGpsPoint?: {
    latitude: number;
    longitude: number;
    timestampMs: number;
  };
  strainScore?: number;
};
export type WorkoutSummary = { title: string; phase: WorkoutPhase };
export const activityFor = (key: SportKey) =>
  activities.find(activity => activity.key === key)!;
export function sportKey(record: DeviceRecord): SportKey | undefined {
  const label =
    typeof record.sportType === 'string'
      ? record.sportType
          .trim()
          .toUpperCase()
          .replace(/[\s-]+/g, '_')
      : undefined;
  if (label === 'GYM' || label === 'GYM_WORKOUT' || label === 'FITNESS')
    return 'FITNESS';
  return activities.find(
    activity =>
      activity.key === record.sportKey ||
      activity.key === record.sportType ||
      activity.title.toUpperCase().replace(/[\s-]+/g, '_') === label ||
      activity.id === record.sportType ||
      activity.id === record.sportModeType,
  )?.key;
}
export function workoutTitle(record: DeviceRecord): string {
  const key = sportKey(record);
  if (key) return activityFor(key).title;
  if (typeof record.sportType === 'string' && record.sportType.trim()) {
    return record.sportType.trim();
  }
  return 'Workout';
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
  if (record.clockOnly === true) return false;
  return ['distance', 'heartRate', 'calories', 'speed', 'stepCount'].some(
    key => {
      const val = numberField(record, key);
      return val !== undefined;
    },
  );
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
  return time
    ? time
    : numberField(record, 'sportDuration', 'durationSeconds') ?? time;
}
export function computeLiveWorkoutStrain(
  samples: Array<{ seconds: number; bpm: number }>,
  age = 30,
  male = true,
  rhrBpm = 60,
): number {
  if (!samples.length) return 0;
  const safeAge = Number.isFinite(age) && age >= 5 && age <= 120 ? age : 30;
  const maxHr = 208 - 0.7 * safeAge;
  const restHr =
    Number.isFinite(rhrBpm) && rhrBpm >= 30 && rhrBpm <= 120 ? rhrBpm : 60;
  const hrr = Math.max(40, maxHr - restHr);
  const sexFactor = male === false ? 1.67 : 1.92;

  let trimp = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!Number.isFinite(s.bpm) || s.bpm <= restHr) continue;
    const prevSec = i > 0 ? samples[i - 1].seconds : Math.max(0, s.seconds - 5);
    const dtMin = Math.max(
      1 / 60,
      Math.min(2, (s.seconds - prevSec) / 60 || 5 / 60),
    );
    const ratio = (s.bpm - restHr) / hrr;
    if (ratio >= 0.4) {
      const clamped = Math.max(0, Math.min(1.15, ratio));
      trimp += dtMin * clamped * 0.64 * Math.exp(sexFactor * clamped);
    }
  }
  const raw = trimp > 0 ? 21 * (1 - Math.exp(-trimp / 140)) : 0;
  return Math.round(Math.max(0, Math.min(21, raw)) * 10) / 10;
}

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function applyPhoneGpsLocation(
  previous: WorkoutSession | undefined,
  gps: {
    latitude?: unknown;
    longitude?: unknown;
    speedMps?: unknown;
    accuracyMeters?: unknown;
    timestampMs?: unknown;
  },
  now: number,
): WorkoutSession | undefined {
  if (!previous || previous.phase !== 'running') return previous;
  const lat = gps.latitude;
  const lon = gps.longitude;
  if (
    typeof lat !== 'number' ||
    typeof lon !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180 ||
    (lat === 0 && lon === 0)
  ) {
    return previous;
  }
  const accuracy =
    typeof gps.accuracyMeters === 'number' &&
    Number.isFinite(gps.accuracyMeters)
      ? gps.accuracyMeters
      : undefined;
  if (accuracy !== undefined && accuracy > 65) return previous;

  const ts =
    typeof gps.timestampMs === 'number' && Number.isFinite(gps.timestampMs)
      ? gps.timestampMs
      : now;
  const elapsed = elapsedSeconds(previous, now);
  let gpsDistanceMeters = previous.gpsDistanceMeters ?? 0;
  let deltaMeters = 0;
  let deltaSec = 1;

  if (previous.lastGpsPoint) {
    deltaMeters = haversineMeters(
      previous.lastGpsPoint.latitude,
      previous.lastGpsPoint.longitude,
      lat,
      lon,
    );
    deltaSec = Math.max(0.5, (ts - previous.lastGpsPoint.timestampMs) / 1000);
    // Reject GPS teleport spikes (>100 km/h)
    if (deltaMeters / deltaSec > 28) return previous;
    if (deltaMeters >= 1.5) {
      gpsDistanceMeters += deltaMeters;
    }
  }

  const rawSpeedMps =
    typeof gps.speedMps === 'number' &&
    Number.isFinite(gps.speedMps) &&
    gps.speedMps >= 0
      ? gps.speedMps
      : undefined;
  const gpsSpeedKmh =
    rawSpeedMps !== undefined
      ? rawSpeedMps * 3.6
      : previous.lastGpsPoint && deltaMeters >= 1.5
      ? (deltaMeters / deltaSec) * 3.6
      : previous.gpsSpeedKmh ?? 0;

  const prevRoute = previous.route ?? [];
  const shouldAppend = !previous.lastGpsPoint || deltaMeters >= 3;
  const route = shouldAppend
    ? [
        ...prevRoute.slice(-9999),
        {
          latitude: lat,
          longitude: lon,
          minute: Math.max(0, Math.floor(elapsed / 60)),
          index: prevRoute.length,
          breakBefore: prevRoute.length === 0,
        },
      ]
    : prevRoute;

  return {
    ...previous,
    route,
    gpsDistanceMeters,
    gpsSpeedKmh,
    lastGpsPoint: { latitude: lat, longitude: lon, timestampMs: ts },
    data: {
      ...previous.data,
      gpsFormat: true,
      hasGpsInfo: true,
      route,
      distance: Math.round(gpsDistanceMeters),
      speed: Math.round(gpsSpeedKmh * 1000),
      pace: gpsSpeedKmh > 0.3 ? Math.round(3600 / gpsSpeedKmh) : 0,
    },
  };
}

export function applyLiveWorkoutUpdate(
  previous: WorkoutSession | undefined,
  update: DeviceRecord,
  fallback: SportKey,
  now: number,
  profile?: { age?: number; male?: boolean },
): WorkoutSession | undefined {
  const mapped: DeviceRecord = { ...update };
  mapped.heartSampleIsNew =
    typeof update.heartMeasuredAt !== 'number' ||
    update.heartMeasuredAt > Number(previous?.data.heartMeasuredAt ?? 0);
  mapped.stepSampleIsNew =
    typeof update.movementMeasuredAt !== 'number' ||
    update.movementMeasuredAt > Number(previous?.data.movementMeasuredAt ?? 0);
  if (typeof update.durationSeconds === 'number') {
    mapped.sportDuration = update.durationSeconds;
  }
  if (typeof update.steps === 'number') {
    mapped.stepCount = update.steps;
  }
  if (typeof update.heartRateBpm === 'number') {
    mapped.heartRate = update.heartRateBpm;
  }
  if (typeof update.calories === 'number') {
    // Live protocol stores calories in small calories (1/1000 kcal)
    mapped.calories = update.calories * 1000;
  }

  const sport = sportKey(mapped) ?? previous?.sport ?? fallback;
  const outdoor = activityFor(sport).outdoor;
  const hasPhoneGps = previous?.gpsDistanceMeters !== undefined;

  if (hasPhoneGps && outdoor) {
    mapped.speedSource = 'phone_gps';
    mapped.distance = Math.round(previous!.gpsDistanceMeters!);
    const spd = previous?.gpsSpeedKmh ?? 0;
    mapped.speed = Math.round(spd * 1000);
    if (spd > 0.3) mapped.pace = Math.round(3600 / spd);
  } else {
    const distM =
      typeof update.distanceMeters === 'number' && update.distanceMeters >= 0
        ? update.distanceMeters
        : undefined;
    const durSec =
      typeof update.durationSeconds === 'number' && update.durationSeconds > 0
        ? update.durationSeconds
        : previous
        ? elapsedSeconds(previous, now)
        : 0;
    // Step counts alone cannot establish distance without a calibrated stride.
    if (distM !== undefined) mapped.distance = Math.round(distM);

    let speedKmh =
      typeof update.speedKmh === 'number' && update.speedKmh >= 0
        ? update.speedKmh
        : undefined;
    if (speedKmh !== undefined) mapped.speedSource = 'band_report';
    if (speedKmh === undefined && distM !== undefined && durSec > 2) {
      speedKmh = (distM / durSec) * 3.6;
      mapped.speedSource = 'session_average';
    }
    if (speedKmh !== undefined) {
      mapped.speed = Math.round(speedKmh * 1000);
      if (speedKmh > 0.3) mapped.pace = Math.round(3600 / speedKmh);
    }
  }

  const next = applyWorkoutReport(previous, mapped, sport, now);
  if (!next) return next;

  const strainScore = computeLiveWorkoutStrain(
    next.samples,
    profile?.age,
    profile?.male,
  );
  return {
    ...next,
    telemetryAt:
      typeof update.measuredAt === 'number' && update.measuredAt > 0
        ? update.measuredAt
        : update.clockOnly === true
        ? previous?.telemetryAt
        : next.telemetryAt,
    route: previous?.route ?? next.route,
    gpsDistanceMeters: previous?.gpsDistanceMeters,
    gpsSpeedKmh: previous?.gpsSpeedKmh,
    lastGpsPoint: previous?.lastGpsPoint,
    strainScore,
    data: {
      ...next.data,
      strainScore,
      ...(previous?.route
        ? { route: previous.route, gpsFormat: true, hasGpsInfo: true }
        : {}),
    },
  };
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
    confirmedControl === 'STOP'
      ? 'finished'
      : workoutPhase(record) ??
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
  const incomingHeart = numberField(record, 'heartRate');
  if (
    incomingHeart !== undefined &&
    (incomingHeart < 25 || incomingHeart > 240)
  ) {
    delete data.heartRate;
    if (!reset && previous?.data.heartRate !== undefined) {
      data.heartRate = previous.data.heartRate;
      data.heartMeasuredAt = previous.data.heartMeasuredAt;
    }
  }
  const seconds =
    numberField(record, 'sportDuration', 'sportTime') ??
    (reset || !previous ? 0 : elapsedSeconds(previous, now));
  const bpm = numberField(record, 'heartRate');
  const samples = reset ? [] : [...(previous?.samples ?? [])];
  const heartTotals = reset
    ? { sum: 0, count: 0, max: 0 }
    : {
        ...(previous?.heartTotals ?? {
          sum: samples.reduce((sum, sample) => sum + sample.bpm, 0),
          count: samples.length,
          max: samples.length
            ? Math.max(...samples.map(sample => sample.bpm))
            : 0,
        }),
      };
  if (
    record.clockOnly !== true &&
    record.heartSampleIsNew !== false &&
    bpm !== undefined &&
    bpm >= 25 &&
    bpm <= 240 &&
    samples.at(-1)?.seconds !== seconds
  ) {
    samples.push({ seconds, bpm });
    heartTotals.sum += bpm;
    heartTotals.count++;
    heartTotals.max = Math.max(heartTotals.max, bpm);
  }
  if (phase === 'finished') {
    data.workoutFinished = true;
    if (heartTotals.count) {
      data.avgHeartRateBpm = Math.round(heartTotals.sum / heartTotals.count);
      data.maxHeartRateBpm = heartTotals.max;
      data.heartRateSampleCount = heartTotals.count;
    }
  }
  const movementSamples = reset ? [] : [...(previous?.movementSamples ?? [])];
  const steps = numberField(record, 'stepCount');
  if (
    record.clockOnly !== true &&
    record.stepSampleIsNew !== false &&
    steps !== undefined
  ) {
    const at = numberField(record, 'movementMeasuredAt') ?? now;
    if (at > (movementSamples.at(-1)?.at ?? 0))
      movementSamples.push({ at, steps });
  }
  const strainScore = reset
    ? 0
    : typeof data.strainScore === 'number'
    ? data.strainScore
    : computeLiveWorkoutStrain(samples);
  return {
    sport,
    phase,
    data: { ...data, ...(strainScore > 0 ? { strainScore } : {}) },
    seconds,
    receivedAt: now,
    telemetryAt: hasWorkoutTelemetry(record)
      ? now
      : reset
      ? undefined
      : previous?.telemetryAt,
    samples: samples.slice(-90),
    heartTotals,
    movementSamples: movementSamples.slice(-12),
    ...(reset
      ? {}
      : {
          route: previous?.route,
          gpsDistanceMeters: previous?.gpsDistanceMeters,
          gpsSpeedKmh: previous?.gpsSpeedKmh,
          lastGpsPoint: previous?.lastGpsPoint,
        }),
    strainScore,
  };
}

/** Cadence needs multiple actual counter reports; the local session clock is insufficient. */
export function workoutCadence(session?: WorkoutSession) {
  const samples = session?.movementSamples ?? [];
  const end = samples.at(-1);
  if (!end) return undefined;
  const start = samples.find(
    sample => end.at - sample.at >= 5000 && end.at - sample.at <= 30000,
  );
  if (!start || end.steps < start.steps) return undefined;
  const cadence = ((end.steps - start.steps) * 60000) / (end.at - start.at);
  return cadence <= 300 ? Math.round(cadence) : undefined;
}

export function workoutActivityCounts(caps: Capabilities) {
  const total = caps.bandSportModeCount;
  return {
    app: activities.length,
    band:
      typeof total === 'number' && Number.isInteger(total) && total >= 0
        ? total
        : undefined,
  };
}

export function canStartSport(caps: Capabilities, key: SportKey) {
  if (activityFor(key).water && caps.waterWorkouts !== true) return false;
  if (caps.workoutControl === true) return true;
  return (
    caps.legacyWorkoutControl === true &&
    (caps.multipleSportModes !== false || key === 'FITNESS')
  );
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
      ? numberField(record, 'distance', 'distanceMeters')
      : numberField(record, 'distanceMeters');
  const calories =
    live || record.gpsFormat === true
      ? numberField(record, 'calories')
      : undefined;
  const backendKcal =
    typeof record.source === 'string'
      ? numberField(record, 'calories')
      : undefined;
  const kcal =
    backendKcal !== undefined
      ? backendKcal
      : calories === undefined
      ? numberField(record, 'kcals')
      : calories / 1000;
  const validAverage = ['avgHeartRate', 'averRate', 'avgHeartRateBpm']
    .map(key => numberField(record, key))
    .find(value => value !== undefined && value >= 25 && value <= 240);
  const storedSamples = Array.isArray(record.heartRateSamples)
    ? record.heartRateSamples.filter(
        (value): value is number =>
          typeof value === 'number' &&
          Number.isFinite(value) &&
          value >= 25 &&
          value <= 240,
      )
    : [];
  const average =
    validAverage ??
    (storedSamples.length
      ? Math.round(
          storedSamples.reduce((sum, bpm) => sum + bpm, 0) /
            storedSamples.length,
        )
      : undefined);
  const showAverage = !live || record.workoutFinished === true;
  const heart = !showAverage ? numberField(record, 'heartRate') : average;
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
  const steps = numberField(record, 'stepCount', 'steps');
  const strain =
    typeof record.strainScore === 'number' &&
    Number.isFinite(record.strainScore)
      ? record.strainScore
      : undefined;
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
      label: showAverage ? 'Average heart rate' : 'Heart rate',
      value:
        heart && heart >= 25 && heart <= 240 ? String(Math.round(heart)) : '—',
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
    ...(live || strain !== undefined
      ? [
          {
            key: 'strain',
            label: live ? 'Live strain' : 'Strain',
            value: (strain ?? 0).toFixed(1),
            unit: '/ 21',
          },
        ]
      : []),
  ];
}
