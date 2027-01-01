export type ValdusDeviceModel = 'vitro' | 'vigor' | 'vanta';

export type RawOriginBlock = {
  timestamp: string;
  heartRateBpm?: number;
  hrvMs?: number;
  spo2Percent?: number;
  steps?: number;
  calories?: number;
  skinTempCelsius?: number;
};

export type RawSleepStage = 'awake' | 'light' | 'deep' | 'rem';

export type RawSleepInterval = {
  startTime: string;
  endTime: string;
  stage: RawSleepStage;
  sessionId?: string;
};

export type RawSleepSession = {
  sessionId: string;
  sessionStartTime: string;
  sessionEndTime: string;
  intervals: RawSleepInterval[];
};

export type DashboardSleepSession = {
  sessionId: string;
  label: string;
  startTime: string;
  endTime: string;
  asleepMinutes: number;
  restorativeMinutes: number;
};

export type DashboardTimelineStage = {
  startTime: string;
  endTime: string;
  stage: RawSleepStage;
  minutes?: number;
  sessionIndex?: number;
  isInterSessionGap?: boolean;
};

export type GpsWorkoutPayload = {
  startTime: string;
  endTime?: string;
  sportType?: string;
  durationSeconds?: number;
  distanceMeters?: number;
  calories?: number;
  steps?: number;
  avgHeartRateBpm?: number;
  maxHeartRateBpm?: number;
  source?: 'manual' | 'band_sport' | 'auto_detected';
  confirmed?: boolean;
  strainScore?: number;
  heartRateSamples?: number[];
  route?: Array<{ latitude: number; longitude: number; minute?: number }>;
};

export type EcgSpotCheckPayload = {
  timestamp: string;
  heartRateBpm?: number;
  hrvMs?: number;
  sampleRateHz?: number;
  durationSeconds?: number;
  rawAdc?: Array<number | null>;
};

export type RawSyncUploadPayload = {
  deviceId: string;
  firmware?: string;
  deviceModel: ValdusDeviceModel;
  syncTimestamp: string;
  deviceCapabilities?: {
    hasGps?: boolean;
    hasEcg?: boolean;
    hasTemp?: boolean;
  };
  originBlocks: RawOriginBlock[];
  sleepIntervals: RawSleepInterval[];
  sleepSessions?: RawSleepSession[];
  gpsWorkouts: GpsWorkoutPayload[];
  sportSessions?: GpsWorkoutPayload[];
  ecgSpotChecks: EcgSpotCheckPayload[];
};

export type DashboardResponse = {
  recovery: {
    hrvUnit?: 'ms' | 'sdk-unit';
    score: number | null;
    zone: 'green' | 'yellow' | 'red' | 'unknown';
    hrvMs: number | null;
    hrvBaselineMs: number | null;
    rhrBpm: number | null;
    rhrBaselineBpm: number | null;
    baselineDays?: number;
    sleepPerformancePercent: number;
    illnessAlert: boolean;
    insight: string;
  };
  strain: {
    score: number | null;
    observedMinutes?: number;
    targetRange: [number, number];
    zonesMinutes: {
      z1: number;
      z2: number;
      z3: number;
      z4: number;
      z5: number;
    };
    calories: number;
    insight: string;
  };
  sleep: {
    available?: boolean;
    performancePercent?: number;
    totalMinutes: number;
    needMinutes: number;
    efficiencyPercent: number;
    restorativeMinutes: number;
    recommendedBedtime: string;
    sessions?: DashboardSleepSession[];
    timelineStages?: DashboardTimelineStage[];
    stages: DashboardTimelineStage[];
  };
  deviceCapabilities: {
    hasGps: boolean;
    hasEcg: boolean;
    hasTemp: boolean;
  };
};

export type BridgeCapabilities = {
  authenticated?: boolean;
  deviceId?: string;
  deviceName?: string;
  deviceNumber?: number;
  firmware?: string;
  originProtocolVersion?: number;
  ecg?: boolean;
  temperatureFunction?: boolean;
  temperature?: boolean;
  hrvFunction?: boolean;
  hrv?: boolean;
  precisionSleep?: boolean;
  sportModel?: boolean;
  workouts?: boolean;
  agps?: boolean;
  workoutGps?: boolean | null;
};

export interface ValdusNativeBridge {
  authenticateAndGetCapabilities(password: string): Promise<BridgeCapabilities>;
  enableContinuousTracking(): Promise<unknown>;
  syncRawOriginData(days: number): Promise<RawOriginBlock[]>;
  syncRawSleepData(
    days: number,
  ): Promise<RawSleepSession[] | RawSleepInterval[]>;
  readSportGpsData?(): Promise<unknown[]>;
  stopSensors?(includeSport: boolean): Promise<void>;
  startEcgStream?(): Promise<EcgSpotCheckPayload | null>;
  getLastSyncedTimestamp?(deviceId: string): Promise<string | null>;
  setLastSyncedTimestamp?(
    deviceId: string,
    isoTimestamp: string,
  ): Promise<void>;
}

/** Distinguish Valdus Vitro, Vigor, and Vanta from advertised name / deviceNumber + Veepoo capabilities. */
export function detectValdusModel(
  deviceName?: string | null,
  caps?: BridgeCapabilities | null,
): ValdusDeviceModel {
  const name = (deviceName ?? caps?.deviceName ?? '').toLowerCase();
  if (name.includes('vigor')) return 'vigor';
  if (name.includes('vanta')) return 'vanta';
  if (name.includes('vitro')) return 'vitro';

  const hasEcg = caps?.ecg === true;
  const hasTemp =
    caps?.temperatureFunction === true || caps?.temperature === true;
  const hasGps =
    caps?.agps === true ||
    caps?.workoutGps === true ||
    (caps?.sportModel === true && !hasEcg && !hasTemp);

  if (hasGps && !hasEcg) return 'vigor';
  if (hasEcg || hasTemp) return 'vitro';
  return 'vitro';
}

function resolveWorkoutStartIso(
  raw: Record<string, unknown>,
): string | undefined {
  if (
    typeof raw.recordedAtUtc === 'string' &&
    Number.isFinite(Date.parse(raw.recordedAtUtc))
  ) {
    return new Date(Date.parse(raw.recordedAtUtc)).toISOString();
  }
  if (
    typeof raw.startTime === 'string' &&
    Number.isFinite(Date.parse(raw.startTime))
  ) {
    return new Date(Date.parse(raw.startTime)).toISOString();
  }
  if (raw.startTime && typeof raw.startTime === 'object') {
    const st = raw.startTime as Record<string, unknown>;
    const dateStr = typeof raw.date === 'string' ? raw.date.trim() : '';
    const h = typeof st.hour === 'number' ? st.hour : undefined;
    const m = typeof st.minute === 'number' ? st.minute : undefined;
    const s = typeof st.second === 'number' ? st.second : 0;
    if (dateStr && h !== undefined && m !== undefined) {
      const hh = String(Math.floor(h)).padStart(2, '0');
      const mm = String(Math.floor(m)).padStart(2, '0');
      const ss = String(Math.floor(s)).padStart(2, '0');
      const parsed = Date.parse(`${dateStr}T${hh}:${mm}:${ss}`);
      if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
    }
  }
  return undefined;
}

function normalizeWorkoutForUpload(
  raw: Record<string, unknown>,
): GpsWorkoutPayload | null {
  const startTime = resolveWorkoutStartIso(raw);
  if (!startTime) return null;
  const durationSeconds =
    typeof raw.sportDuration === 'number'
      ? raw.sportDuration
      : typeof raw.sportTime === 'number'
      ? raw.sportTime
      : typeof raw.durationSeconds === 'number'
      ? raw.durationSeconds
      : undefined;
  const endTime =
    typeof raw.endTime === 'string' && Number.isFinite(Date.parse(raw.endTime))
      ? new Date(Date.parse(raw.endTime)).toISOString()
      : durationSeconds !== undefined && durationSeconds > 0
      ? new Date(Date.parse(startTime) + durationSeconds * 1000).toISOString()
      : undefined;
  const distanceMeters =
    typeof raw.distance === 'number'
      ? raw.distance
      : typeof raw.distanceMeters === 'number'
      ? raw.distanceMeters
      : undefined;
  const calories =
    typeof raw.kcals === 'number'
      ? raw.kcals
      : typeof raw.calories === 'number'
      ? raw.calories
      : undefined;
  const steps =
    typeof raw.stepCount === 'number'
      ? raw.stepCount
      : typeof raw.steps === 'number'
      ? raw.steps
      : undefined;
  const avgHeartRateBpm =
    typeof raw.averRate === 'number' && raw.averRate > 0 && raw.averRate < 254
      ? raw.averRate
      : typeof raw.avgHeartRate === 'number' &&
        raw.avgHeartRate > 0 &&
        raw.avgHeartRate < 254
      ? raw.avgHeartRate
      : typeof raw.avgHeartRateBpm === 'number' && raw.avgHeartRateBpm > 0
      ? raw.avgHeartRateBpm
      : undefined;
  const route = Array.isArray(raw.route)
    ? raw.route.filter(
        (p): p is { latitude: number; longitude: number; minute?: number } =>
          !!p &&
          typeof p === 'object' &&
          typeof (p as { latitude?: unknown }).latitude === 'number' &&
          typeof (p as { longitude?: unknown }).longitude === 'number',
      )
    : undefined;
  const sportType =
    typeof raw.sportKey === 'string' && raw.sportKey
      ? raw.sportKey
      : typeof raw.sportType === 'string' && raw.sportType
      ? raw.sportType
      : 'outdoor';
  return {
    startTime,
    ...(endTime ? { endTime } : {}),
    sportType,
    source: 'band_sport',
    confirmed: true,
    ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    ...(distanceMeters !== undefined ? { distanceMeters } : {}),
    ...(calories !== undefined ? { calories } : {}),
    ...(steps !== undefined && steps >= 0 ? { steps } : {}),
    ...(avgHeartRateBpm !== undefined ? { avgHeartRateBpm } : {}),
    ...(route && route.length ? { route } : {}),
  };
}

function deduplicateSessionsClient(
  sessions: RawSleepSession[],
): RawSleepSession[] {
  const deduped: RawSleepSession[] = [];
  for (const s of sessions) {
    const sMs = Date.parse(s.sessionStartTime);
    const eMs = Date.parse(s.sessionEndTime);
    if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs) continue;
    const dupIdx = deduped.findIndex(prev => {
      if (prev.sessionId === s.sessionId) return true;
      const pS = Date.parse(prev.sessionStartTime);
      const pE = Date.parse(prev.sessionEndTime);
      const overlap = Math.max(0, Math.min(pE, eMs) - Math.max(pS, sMs));
      const minLen = Math.min(pE - pS, eMs - sMs);
      return minLen > 0 && overlap / minLen > 0.8;
    });
    if (dupIdx >= 0) {
      if (s.intervals.length >= deduped[dupIdx].intervals.length) {
        deduped[dupIdx] = s;
      }
    } else {
      deduped.push(s);
    }
  }
  return deduped;
}

export function rawHistoryDays(
  lastSyncedIso: string | null,
  nowMs: number,
  requested?: number,
): number {
  if (requested !== undefined && Number.isFinite(requested))
    return Math.max(1, Math.min(7, Math.floor(requested)));
  const previousMs = lastSyncedIso ? Date.parse(lastSyncedIso) : NaN;
  if (!Number.isFinite(previousMs) || previousMs > nowMs) return 3;
  const day = (ms: number) => {
    const date = new Date(ms);
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  };
  // Keep yesterday for late-arriving overnight sleep and health records.
  return Math.max(
    2,
    Math.min(7, Math.round((day(nowMs) - day(previousMs)) / 86400000) + 2),
  );
}

export async function runSequentialValdusSync(
  bridge: ValdusNativeBridge,
  options: {
    deviceId: string;
    deviceName?: string;
    password?: string;
    days?: number;
    pendingEcgSpotChecks?: EcgSpotCheckPayload[];
    upload: (payload: RawSyncUploadPayload) => Promise<unknown>;
    now?: () => number;
    isCurrent?: () => boolean;
    yieldRequested?: () => boolean;
    onProgress?: (progress: number, stage: string) => void;
    advanceCheckpoint?: boolean;
    capturedHistory?: boolean;
  },
): Promise<{
  payload: RawSyncUploadPayload;
  capabilities: BridgeCapabilities;
  withheldTimeRecords: number;
}> {
  const nowMs = options.now ? options.now() : Date.now();
  const syncTimestamp = new Date(nowMs).toISOString();
  const check = () => {
    if (options.isCurrent && !options.isCurrent())
      throw new Error('Band changed. Sync cancelled.');
    if (options.yieldRequested?.())
      throw new Error('Sync paused for your band action. Pull down to resume.');
  };
  const progress = (value: number, stage: string) => {
    check();
    options.onProgress?.(value, stage);
  };

  // 1. Authenticate & inspect hardware capability flags sequentially
  progress(0, 'Checking band');
  const capabilities = await bridge.authenticateAndGetCapabilities(
    options.password ?? '',
  );
  check();
  if (
    capabilities.deviceId &&
    capabilities.deviceId.toLowerCase() !== options.deviceId.toLowerCase()
  )
    throw new Error('The connected band changed. Sync cancelled.');
  const deviceModel = detectValdusModel(options.deviceName, capabilities);

  // History reads must not change the user's monitoring settings or stop sensors.

  // 3. Extract raw 5-minute origin blocks and sleep stage intervals sequentially
  const lastSyncedIso =
    (await bridge.getLastSyncedTimestamp?.(options.deviceId)) ?? null;
  check();
  const days = rawHistoryDays(lastSyncedIso, nowMs, options.days);
  progress(
    10,
    options.capturedHistory
      ? 'Preparing captured health data'
      : 'Reading health history',
  );
  const rawOrigin = await bridge.syncRawOriginData(days);
  progress(
    45,
    options.capturedHistory
      ? 'Preparing captured sleep data'
      : 'Reading sleep history',
  );
  const rawSleep = await bridge.syncRawSleepData(days);
  progress(70, 'Reading workouts');

  // 4. Extract onboard flash sport sessions (readSportModelOrigin) whenever sportModel is supported or on Vigor
  let rawWorkouts: GpsWorkoutPayload[] = [];
  const shouldReadSportOrigin =
    Boolean(bridge.readSportGpsData) &&
    (deviceModel === 'vigor' ||
      capabilities?.sportModel === true ||
      capabilities?.workouts === true);
  if (shouldReadSportOrigin && bridge.readSportGpsData) {
    const items = await bridge.readSportGpsData();
    check();
    rawWorkouts = (Array.isArray(items) ? items : [])
      .map(item =>
        item && typeof item === 'object'
          ? normalizeWorkoutForUpload(item as Record<string, unknown>)
          : null,
      )
      .filter((w): w is GpsWorkoutPayload => w !== null);
  }

  // 5. Filter out records older than locally persisted lastSyncedTimestamp
  const lastSyncedMs = lastSyncedIso ? Date.parse(lastSyncedIso) : NaN;
  let withheldTimeRecords = 0;
  const recordedTime = (iso: string): number | undefined => {
    if (typeof iso !== 'string') return undefined;
    const match =
      /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d{1,3})?(Z|([+-])(\d\d):(\d\d))$/.exec(
        iso,
      );
    const ms = Date.parse(iso);
    if (
      !match ||
      !Number.isFinite(ms) ||
      ms < Date.UTC(2000, 0, 1) ||
      ms > nowMs + 300000
    )
      return undefined;
    const offset =
      match[2] === 'Z'
        ? 0
        : (match[3] === '+' ? 1 : -1) *
          (Number(match[4]) * 60 + Number(match[5])) *
          60000;
    if (new Date(ms + offset).toISOString().slice(0, 19) !== match[1])
      return undefined;
    return ms;
  };
  const isNewer = (
    times: string[],
    children: string[] = [],
    ignoreCheckpoint = false,
  ) => {
    const parsed = times.map(recordedTime);
    if (
      parsed.some(at => at === undefined) ||
      children.some(time => recordedTime(time) === undefined) ||
      (parsed.length === 2 && parsed[1]! < parsed[0]!)
    ) {
      withheldTimeRecords++;
      return false;
    }
    const ms = parsed.at(-1)!;
    const checkpoint =
      Number.isFinite(lastSyncedMs) && lastSyncedMs <= nowMs + 300000
        ? lastSyncedMs
        : NaN;
    return ignoreCheckpoint || !Number.isFinite(checkpoint) || ms > checkpoint;
  };

  const originBlocks = (Array.isArray(rawOrigin) ? rawOrigin : []).filter(
    block => isNewer([block.timestamp]),
  );

  const hasTemp =
    capabilities?.temperatureFunction === true ||
    capabilities?.temperature === true ||
    originBlocks.some(block => typeof block.skinTempCelsius === 'number');
  const hasEcg = capabilities?.ecg === true;
  const hasGps =
    deviceModel === 'vigor' ||
    capabilities?.agps === true ||
    capabilities?.workoutGps === true ||
    capabilities?.sportModel === true;

  const rawSleepList = Array.isArray(rawSleep) ? rawSleep : [];
  const isSessionArray = rawSleepList.some(
    item =>
      !!item &&
      typeof item === 'object' &&
      'sessionStartTime' in item &&
      'sessionEndTime' in item,
  );

  const sleepSessions: RawSleepSession[] = isSessionArray
    ? deduplicateSessionsClient(
        (rawSleepList as RawSleepSession[]).filter(session =>
          isNewer(
            [session.sessionStartTime, session.sessionEndTime],
            session.intervals.flatMap(interval => [
              interval.startTime,
              interval.endTime,
            ]),
          ),
        ),
      )
    : [];

  const sleepIntervals: RawSleepInterval[] = !isSessionArray
    ? (rawSleepList as RawSleepInterval[]).filter(interval =>
        isNewer([interval.startTime, interval.endTime]),
      )
    : [];

  const sportSessions = rawWorkouts.filter(w =>
    // Workout reads have their own cadence. A later discovery or HR/route
    // correction must not be discarded by the more recent health checkpoint.
    isNewer([w.startTime, w.endTime ?? w.startTime], [], true),
  );
  const gpsWorkouts = deviceModel === 'vigor' ? sportSessions : [];

  const ecgSpotChecks =
    deviceModel === 'vitro' || deviceModel === 'vanta'
      ? (options.pendingEcgSpotChecks ?? []).filter(c => isNewer([c.timestamp]))
      : [];

  const payload: RawSyncUploadPayload = {
    deviceId: options.deviceId,
    firmware: capabilities.firmware,
    deviceModel,
    syncTimestamp,
    deviceCapabilities: { hasGps, hasEcg, hasTemp },
    originBlocks,
    sleepIntervals,
    ...(sleepSessions.length ? { sleepSessions } : {}),
    gpsWorkouts,
    ...(sportSessions.length ? { sportSessions } : {}),
    ecgSpotChecks,
  };

  progress(90, 'Saving synced history');
  await options.upload(payload);
  check();
  if (options.advanceCheckpoint !== false)
    await bridge.setLastSyncedTimestamp?.(options.deviceId, syncTimestamp);
  progress(100, 'History synced');

  return { payload, capabilities, withheldTimeRecords };
}
