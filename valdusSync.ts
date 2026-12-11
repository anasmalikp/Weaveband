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
};

export type GpsWorkoutPayload = {
  startTime: string;
  endTime?: string;
  sportType?: string;
  durationSeconds?: number;
  distanceMeters?: number;
  calories?: number;
  avgHeartRateBpm?: number;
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
  deviceModel: ValdusDeviceModel;
  syncTimestamp: string;
  deviceCapabilities?: {
    hasGps?: boolean;
    hasEcg?: boolean;
    hasTemp?: boolean;
  };
  originBlocks: RawOriginBlock[];
  sleepIntervals: RawSleepInterval[];
  gpsWorkouts: GpsWorkoutPayload[];
  ecgSpotChecks: EcgSpotCheckPayload[];
};

export type DashboardResponse = {
  recovery: {
    score: number;
    zone: 'green' | 'yellow' | 'red';
    hrvMs: number;
    hrvBaselineMs: number;
    rhrBpm: number;
    rhrBaselineBpm: number;
    sleepPerformancePercent: number;
    illnessAlert: boolean;
    insight: string;
  };
  strain: {
    score: number;
    targetRange: [number, number];
    zonesMinutes: { z1: number; z2: number; z3: number; z4: number; z5: number };
    calories: number;
    insight: string;
  };
  sleep: {
    totalMinutes: number;
    needMinutes: number;
    efficiencyPercent: number;
    restorativeMinutes: number;
    recommendedBedtime: string;
    stages: Array<{
      startTime: string;
      endTime: string;
      stage: RawSleepStage;
      minutes?: number;
    }>;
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
  syncRawSleepData(days: number): Promise<RawSleepInterval[]>;
  readSportGpsData?(): Promise<unknown[]>;
  startEcgStream?(): Promise<EcgSpotCheckPayload | null>;
  getLastSyncedTimestamp?(deviceId: string): Promise<string | null>;
  setLastSyncedTimestamp?(deviceId: string, isoTimestamp: string): Promise<void>;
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

function normalizeWorkoutForUpload(raw: Record<string, unknown>): GpsWorkoutPayload | null {
  const startTime =
    typeof raw.recordedAtUtc === 'string'
      ? raw.recordedAtUtc
      : typeof raw.startTime === 'string'
      ? raw.startTime
      : undefined;
  if (!startTime || !Number.isFinite(Date.parse(startTime))) return null;
  const durationSeconds =
    typeof raw.sportDuration === 'number'
      ? raw.sportDuration
      : typeof raw.durationSeconds === 'number'
      ? raw.durationSeconds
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
  const avgHeartRateBpm =
    typeof raw.averRate === 'number'
      ? raw.averRate
      : typeof raw.avgHeartRateBpm === 'number'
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
  return {
    startTime,
    sportType: typeof raw.sportType === 'string' ? raw.sportType : 'outdoor',
    ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    ...(distanceMeters !== undefined ? { distanceMeters } : {}),
    ...(calories !== undefined ? { calories } : {}),
    ...(avgHeartRateBpm !== undefined && avgHeartRateBpm > 0
      ? { avgHeartRateBpm }
      : {}),
    ...(route && route.length ? { route } : {}),
  };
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
  },
): Promise<{
  payload: RawSyncUploadPayload;
  capabilities: BridgeCapabilities;
}> {
  const nowMs = options.now ? options.now() : Date.now();
  const syncTimestamp = new Date(nowMs).toISOString();

  // 1. Authenticate & inspect hardware capability flags sequentially
  const capabilities = await bridge.authenticateAndGetCapabilities(
    options.password ?? '',
  );
  const deviceModel = detectValdusModel(options.deviceName, capabilities);

  // 2. Enable 24/7 continuous 5-min HR, overnight SpO2/HRV, and auto skin temp
  await bridge.enableContinuousTracking();

  // 3. Extract raw 5-minute origin blocks and sleep stage intervals sequentially
  const days = Math.max(1, Math.min(7, options.days ?? 3));
  const rawOrigin = await bridge.syncRawOriginData(days);
  const rawSleep = await bridge.syncRawSleepData(days);

  // 4. Extract GPS workouts only for Vigor
  let rawWorkouts: GpsWorkoutPayload[] = [];
  if (deviceModel === 'vigor' && bridge.readSportGpsData) {
    const items = await bridge.readSportGpsData();
    rawWorkouts = (Array.isArray(items) ? items : [])
      .map(item =>
        item && typeof item === 'object'
          ? normalizeWorkoutForUpload(item as Record<string, unknown>)
          : null,
      )
      .filter((w): w is GpsWorkoutPayload => w !== null);
  }

  // 5. Filter out records older than locally persisted lastSyncedTimestamp
  const lastSyncedIso =
    (await bridge.getLastSyncedTimestamp?.(options.deviceId)) ?? null;
  const lastSyncedMs = lastSyncedIso ? Date.parse(lastSyncedIso) : NaN;
  const isNewer = (iso: string) => {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return false;
    return Number.isFinite(lastSyncedMs) ? ms > lastSyncedMs : true;
  };

  const originBlocks = (Array.isArray(rawOrigin) ? rawOrigin : []).filter(
    block => isNewer(block.timestamp),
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

  const sleepIntervals = (Array.isArray(rawSleep) ? rawSleep : []).filter(
    interval => isNewer(interval.endTime),
  );

  const gpsWorkouts =
    deviceModel === 'vigor'
      ? rawWorkouts.filter(w => isNewer(w.startTime))
      : [];

  const ecgSpotChecks =
    deviceModel === 'vitro' || deviceModel === 'vanta'
      ? (options.pendingEcgSpotChecks ?? []).filter(c => isNewer(c.timestamp))
      : [];

  const payload: RawSyncUploadPayload = {
    deviceId: options.deviceId,
    deviceModel,
    syncTimestamp,
    deviceCapabilities: { hasGps, hasEcg, hasTemp },
    originBlocks,
    sleepIntervals,
    gpsWorkouts,
    ecgSpotChecks,
  };

  await options.upload(payload);
  await bridge.setLastSyncedTimestamp?.(options.deviceId, syncTimestamp);

  return { payload, capabilities };
}
