import type { Capabilities, DeviceRecord } from './health';
import type { HealthCache } from './healthSync';

export const capabilityKeys = [
  'hasHr',
  'hasHrv',
  'hasSleep',
  'hasSleepStages',
  'hasSteps',
  'hasSpo2',
  'hasSkinTemp',
  'hasEcg',
  'hasBp',
  'hasGps',
  'hasContinuousHr',
] as const;
export type CapabilityManifest = Record<
  (typeof capabilityKeys)[number],
  boolean | null
> & {
  version: 1;
  deviceId: string;
  platform: 'android' | 'ios';
  sdkVersion: string;
  firmware: string;
  model: string;
  reportedAtUtc: string;
  hrvMetric: 'rmssd' | 'sdnn' | 'sdk-unspecified' | 'unknown';
  ecgAmplitudeUnit: 'adc' | 'microvolt';
  evidence: Record<string, string>;
};
export const streamNames = [
  'hrLogs',
  'hrvLogs',
  'sleepSessions',
  'stepLogs',
  'tempLogs',
  'ecgRecordings',
  'bpLogs',
  'spo2Logs',
] as const;
export type StreamName = (typeof streamNames)[number];
export type BiometricRow = DeviceRecord & {
  recordedAtUtc: string;
  source: string;
};
export type BiometricBatch = {
  version: 1;
  deviceCapabilities: CapabilityManifest;
} & Partial<Record<StreamName, BiometricRow[]>>;
export type TimeMetadata = {
  recordedAtUtc: string;
  utcOffsetMinutes?: number;
  sourceLocal?: string;
  timestampConfidence: string;
  capturedAtUtc?: string;
};
const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const between = (value: unknown, min: number, max: number): value is number =>
  finite(value) && value >= min && value <= max;
const flag = (caps: Capabilities, key: string) =>
  typeof caps[key] === 'boolean' ? (caps[key] as boolean) : null;

/** Unknown is distinct from unsupported. Observations can confirm a stream, not an absent sensor. */
export function deviceManifest(
  cache: HealthCache,
  now = Date.now(),
): CapabilityManifest {
  const caps = cache.capabilities ?? {};
  const rows = Object.values(cache.datasets).flat();
  const observed = (name: string) =>
    rows.some(row => {
      const values = row.values as DeviceRecord | undefined;
      return finite(values?.[name]) && Number(values?.[name]) > 0;
    });
  return {
    version: 1,
    deviceId: cache.address,
    platform: 'android',
    sdkVersion: String(caps.sdkVersion ?? '2.3.95.15'),
    firmware: String(caps.firmware ?? 'unknown'),
    model: String(caps.deviceNumber ?? 'unknown'),
    reportedAtUtc: new Date(now).toISOString(),
    hasHr: observed('heartRate') ? true : flag(caps, 'heart'),
    hasHrv: flag(caps, 'hrv'),
    hasSleep: cache.datasets.sleep?.length ? true : null,
    hasSleepStages:
      flag(caps, 'precisionSleep') === true ||
      cache.datasets.sleep?.some(row => typeof row.stageLine === 'string')
        ? true
        : null,
    hasSteps: cache.activity ? true : null,
    hasSpo2: flag(caps, 'oxygen'),
    hasSkinTemp: flag(caps, 'verifiedSkinTemperature'),
    hasEcg: flag(caps, 'ecg'),
    hasBp: flag(caps, 'bloodPressure'),
    hasGps: null,
    hasContinuousHr: null,
    hrvMetric: 'sdk-unspecified',
    ecgAmplitudeUnit: 'adc',
    evidence: {
      hr: 'SDK heart-detection flag or observed valid history',
      sleep:
        'Observed sleep sessions; empty history does not establish a sensor',
      stages:
        'Precision flag or observed stage line; per-session completeness is separate',
      skinTemperature:
        'Base/surface temperature site and physical unit are not verified by the supplied reference',
      hrv: 'SDK HRV value is not documented as RMSSD/SDNN; rrValue is a scatter-plot array',
      ecg: 'ADC gain unknown; no conversion to microvolts',
      gps: 'AGPS capability does not establish onboard GNSS',
    },
  };
}

/** UTC is pinned at first receipt by the native adapter. Never re-interpret a pinned time after travel. */
export function recordUtc(row: DeviceRecord): TimeMetadata | undefined {
  if (typeof row.recordedAtUtc === 'string' && /Z$/.test(row.recordedAtUtc)) {
    const at = Date.parse(row.recordedAtUtc);
    if (!Number.isFinite(at)) return undefined;
    return {
      recordedAtUtc: new Date(at).toISOString(),
      utcOffsetMinutes: finite(row.utcOffsetMinutes)
        ? row.utcOffsetMinutes
        : undefined,
      sourceLocal:
        typeof row.sourceLocal === 'string' ? row.sourceLocal : undefined,
      timestampConfidence: String(row.timestampConfidence ?? 'unknown'),
      capturedAtUtc:
        typeof row.capturedAtUtc === 'string'
          ? row.capturedAtUtc
          : new Date(at).toISOString(),
    };
  }
  // Legacy rows with a true epoch are recoverable without guessing a device-local offset.
  const seconds = row.timeStamp ?? row.timestamp;
  const epoch = finite(seconds)
    ? seconds * 1000
    : finite(row.recordedAt)
    ? row.recordedAt
    : undefined;
  if (epoch !== undefined && Number.isFinite(epoch))
    return {
      recordedAtUtc: new Date(epoch).toISOString(),
      timestampConfidence: finite(seconds) ? 'sdk-epoch' : 'phone-receipt',
    };
  // Older local-only cache records cannot be safely assigned UTC after a timezone change.
  return undefined;
}
export function normalizeHealth(
  cache: HealthCache,
  readings: Record<string, DeviceRecord> = {},
  now = Date.now(),
): BiometricBatch {
  const manifest = deviceManifest(cache, now);
  const batch: BiometricBatch = { version: 1, deviceCapabilities: manifest };
  const put = (name: StreamName, row: BiometricRow) => {
    const at = Date.parse(row.recordedAtUtc);
    if (!Number.isFinite(at) || at > now + 300000 || at < Date.UTC(2000, 0, 1))
      return;
    if (typeof row.capturedAtUtc === 'string') {
      const captured = Date.parse(row.capturedAtUtc);
      if (
        !Number.isFinite(captured) ||
        captured > now + 300000 ||
        captured < Date.UTC(2000, 0, 1)
      )
        return;
    }
    (batch[name] ??= []).push(row);
  };
  const normalize = (record: DeviceRecord) => {
    const time = recordUtc(record);
    if (!time) return;
    const values = (
      record.values && typeof record.values === 'object'
        ? record.values
        : record
    ) as DeviceRecord;
    const base = {
      ...time,
      source: String(record.kind ?? record.source ?? 'manual'),
    };
    if (between(values.heartRate, 1, 220))
      put('hrLogs', { ...base, bpm: values.heartRate });
    if (between(values.hrv, 1, 254))
      put('hrvLogs', {
        ...base,
        value: values.hrv,
        metric: 'sdk-unspecified',
        unit: 'sdk-unit',
      });
    if (between(values.oxygen, 1, 100))
      put('spo2Logs', { ...base, percent: values.oxygen });
    if (
      between(values.systolic, 40, 300) &&
      between(values.diastolic, 20, 200) &&
      values.systolic > values.diastolic
    )
      put('bpLogs', {
        ...base,
        systolic: values.systolic,
        diastolic: values.diastolic,
        unit: 'mmHg',
      });
    // Preserve raw temperature with honest units; it cannot drive the skin-temperature score.
    const temperature = values.surfaceTemperature ?? values.temperature;
    if (between(temperature, 1, 150))
      put('tempLogs', {
        ...base,
        rawValue: temperature,
        unit: 'sdk-unit',
        site:
          values.surfaceTemperature !== undefined
            ? 'surface-unverified'
            : 'body-unverified',
      });
    if (
      Number.isInteger(values.steps) &&
      between(values.steps, 0, 200000) &&
      record.stepAggregation === 'interval' &&
      record.stepWindowMinutes === 5
    )
      put('stepLogs', {
        ...base,
        steps: values.steps,
        aggregation: 'interval',
        windowMinutes: 5,
      });
    if (
      Array.isArray(record.rawAdc) &&
      between(record.sampleRate, 1, 5000) &&
      record.rawAdc.length > 1 &&
      record.rawAdc.length <= 30000
    ) {
      const signal = record.rawAdc.map(sample =>
        finite(sample) && Math.abs(sample) < 2147483647 ? sample : null,
      );
      if (signal.some(sample => sample !== null))
        put('ecgRecordings', {
          ...base,
          rawAdc: signal,
          sampleRateHz: record.sampleRate,
          rhythmClassification: null,
          vendorClassification: record.vendorClassification ?? null,
          microvoltGainVerified: false,
        });
    }
  };
  for (const [name, rows] of Object.entries(cache.datasets)) {
    if (name !== 'sleep') {
      rows.forEach(normalize);
      continue;
    }
    for (const row of rows) {
      const start =
        typeof row.startAtUtc === 'string' ? Date.parse(row.startAtUtc) : NaN;
      const end =
        typeof row.endAtUtc === 'string' ? Date.parse(row.endAtUtc) : NaN;
      const minutes = (end - start) / 60000;
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        end > now + 300000 ||
        start < Date.UTC(2000, 0, 1) ||
        !between(minutes, 1, 1440) ||
        !between(row.totalMinutes, 1, minutes + 1)
      )
        continue;
      const time = recordUtc(row);
      const sleep: BiometricRow = {
        ...time,
        recordedAtUtc: new Date(start).toISOString(),
        source: 'sdk-sleep',
        startAtUtc: new Date(start).toISOString(),
        endAtUtc: new Date(end).toISOString(),
        totalMinutes: row.totalMinutes,
        wakeCount: row.wakeCount,
        stagesComplete: false,
      };
      if (
        typeof row.stageLine === 'string' &&
        row.stageFormat === 'precision' &&
        row.stageSeconds === 60 &&
        /^[0-4]+$/.test(row.stageLine) &&
        row.stageLine.length >= minutes * 0.8 &&
        row.stageLine.length <= minutes + 2
      ) {
        sleep.deepMinutes = [...row.stageLine].filter(
          stage => stage === '0',
        ).length;
        sleep.remMinutes = [...row.stageLine].filter(
          stage => stage === '2',
        ).length;
        sleep.awakeMinutes = [...row.stageLine].filter(
          stage => stage === '3' || stage === '4',
        ).length;
        sleep.stagesComplete =
          Number(sleep.deepMinutes) + Number(sleep.remMinutes) <=
          row.totalMinutes;
      }
      put('sleepSessions', sleep);
    }
  }
  Object.values(readings).forEach(normalize);
  if (
    cache.activity &&
    Number.isInteger(cache.activity.steps) &&
    between(cache.activity.steps, 0, 200000) &&
    finite(cache.activityAt)
  ) {
    put('stepLogs', {
      recordedAtUtc: new Date(cache.activityAt).toISOString(),
      source: 'readSportStep',
      timestampConfidence: 'phone-receipt',
      steps: cache.activity.steps,
      aggregation: 'cumulative',
      distanceKm: cache.activity.distance,
      caloriesKcal: cache.activity.calories,
    });
  }
  // Same metric/time is one record even if manual and origin callbacks overlap.
  for (const name of streamNames)
    if (batch[name])
      batch[name] = [
        ...new Map(batch[name]!.map(row => [row.recordedAtUtc, row])).values(),
      ];
  return batch;
}

export type WellnessResponse = {
  algorithmVersion: string;
  day: string;
  interpretation: string;
  readiness: {
    score: number | null;
    status: string;
    activeComponents: Array<{
      name: string;
      score: number;
      normalizedWeight: number;
    }>;
    missingSensors: Array<{ sensor: string; reason: string }>;
    missingData: Array<{ component: string; reason: string }>;
  };
  sleep: {
    score: number | null;
    status: string;
    mode?: string;
    reason?: string;
    durationMinutes?: number;
    targetMinutes?: number;
    sleepEfficiency?: number;
    activeComponents?: Array<{
      name: string;
      score: number;
      normalizedWeight: number;
    }>;
  };
  stress: {
    score: number | null;
    status: string;
    label?: string;
    reason?: string;
  };
  skinTemperature: {
    status: string;
    deltaCelsius: number | null;
    sustainedSpike: boolean;
  } | null;
  bloodPressure: {
    needsCalibration: boolean;
    calibrationExpiresAt: string | null;
  } | null;
  spo2: { flagged: boolean; reason?: string } | null;
};
