export type DeviceRecord = Record<string, unknown>;
export type Capabilities = Record<string, boolean | number | string | null>;
export interface DeviceAPI {
  getWorkoutFavourites?(scope: string): Promise<string[]>;
  saveWorkoutFavourites?(scope: string, favourites: string[]): Promise<void>;
  nativeWorkoutTelemetry?: boolean;
  requestHomeWidget?(): Promise<boolean>;
  getFeatures(): Promise<Capabilities>;
  deviceCommand(action: string, options: DeviceRecord): Promise<unknown>;
  cancelDeviceMeasurement(): Promise<void>;
  startLocationWatch?(intervalMs: number): Promise<void>;
  stopLocationWatch?(): Promise<void>;
}
export const measurements = [
  {
    key: 'temperature',
    title: 'Temperature',
    capability: 'temperatureMeasure',
    history: 'temperature',
  },
  { key: 'hrv', title: 'HRV', capability: 'hrvMeasure', history: 'hrv' },
  { key: 'oxygen', title: 'Blood oxygen', capability: 'oxygen' },
  {
    key: 'bloodPressure',
    title: 'Blood pressure',
    capability: 'bloodPressure',
  },
  { key: 'stress', title: 'Stress', capability: 'stress' },
  { key: 'glucose', title: 'Blood glucose', capability: 'glucoseMeasure' },
  {
    key: 'bloodComponents',
    title: 'Blood components',
    capability: 'bloodComponentsMeasure',
  },
  {
    key: 'bodyComposition',
    title: 'Body composition',
    capability: 'bodyComposition',
  },
] as const;

// Units belong to specific fields; unknown values never acquire an inferred unit.
const fields: Record<string, [string, string, number, number]> = {
  oxygen: ['Blood oxygen', '%', 0, 100],
  bloodOxygen: ['Blood oxygen', '%', 0, 100],
  bloodOxygenValue: ['Blood oxygen', '%', 0, 100],
  heartRate: ['Heart rate', 'bpm', 0, 254],
  heart: ['Heart rate', 'bpm', 0, 254],
  hrv: ['Band HRV', '', 0, 254],
  hrvValue: ['Band HRV', '', 0, 254],
  systolic: ['Systolic', 'mmHg', 0, 300],
  diastolic: ['Diastolic', 'mmHg', 0, 200],
  highPressure: ['Systolic', 'mmHg', 0, 300],
  lowPressure: ['Diastolic', 'mmHg', 0, 200],
  highValue: ['Systolic', 'mmHg', 0, 300],
  lowValue: ['Diastolic', 'mmHg', 0, 200],
  temperature: ['Body temperature', '°C', 0, 60],
  bodyTemperature: ['Body temperature', '°C', 0, 60],
  baseTemperature: ['Skin temperature', '°C', 0, 60],
  surfaceTemperature: ['Skin temperature', '°C', 0, 60],
  glucose: ['Blood glucose', 'mmol/L', 0, 100],
  bloodGlucoseValue: ['Blood glucose', 'mmol/L', 0, 100],
  bloodGlucose: ['Blood glucose', 'mmol/L', 0, 100],
  stress: ['Stress index', '', 0, 100],
  pressure: ['Stress index', '', 0, 100],
  uricAcid: ['Uric acid', 'µmol/L', 0, 1000],
  tCHO: ['Total cholesterol', 'mmol/L', 0, 100],
  tAG: ['Triglycerides', 'mmol/L', 0, 100],
  hDL: ['HDL', 'mmol/L', 0, 100],
  lDL: ['LDL', 'mmol/L', 0, 100],
  bMI: ['BMI', '', 0, 200],
  bodyFatRate: ['Body fat', '%', 0, 100],
  fatRate: ['Fat mass', 'kg', 0, 300],
  fFM: ['Fat-free mass', 'kg', 0, 300],
  muscleRate: ['Muscle', '%', 0, 100],
  muscleMass: ['Muscle mass', 'kg', 0, 300],
  subcutaneousFat: ['Subcutaneous fat', '%', 0, 100],
  bodyWater: ['Body water', '%', 0, 100],
  waterContent: ['Water mass', 'kg', 0, 300],
  skeletalMuscleRate: ['Skeletal muscle', '%', 0, 100],
  boneMass: ['Bone mass', 'kg', 0, 50],
  proteinProportion: ['Protein', '%', 0, 100],
  proteinMass: ['Protein mass', 'kg', 0, 300],
  basalMetabolicRate: ['Basal metabolic rate', 'kcal', 0, 15000],
};
export function readings(
  record: DeviceRecord,
): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  for (const [key, value] of Object.entries(record)) {
    const field = fields[key];
    if (
      field &&
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value > field[2] &&
      value <= field[3]
    ) {
      rows.push({
        label: field[0],
        value: `${Number(value.toFixed(2))}${field[1] ? ` ${field[1]}` : ''}`,
      });
    } else if (
      (key === 'glucoseRisk' || key === 'risk') &&
      typeof value === 'string' &&
      !/UNKNOWN|UNKONW|INVALID/i.test(value)
    ) {
      rows.push({
        label: 'Glucose risk reported by band',
        value: friendly(value),
      });
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      rows.push(...readings(value as DeviceRecord));
    }
  }
  return rows.filter(
    (row, index) =>
      rows.findIndex(other => other.label === row.label) === index,
  );
}
export function friendly(value: unknown): string {
  return String(value ?? '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/^\w/, c => c.toUpperCase());
}

type MeasurementKind = (typeof measurements)[number]['key'];
const measurementFields: Record<MeasurementKind, readonly string[]> = {
  temperature: ['temperature', 'surfaceTemperature'],
  hrv: ['hrv'],
  oxygen: ['oxygen'],
  bloodPressure: ['systolic', 'diastolic'],
  stress: ['stress'],
  glucose: ['glucose'],
  bloodComponents: ['uricAcid', 'tCHO', 'tAG', 'hDL', 'lDL'],
  bodyComposition: [
    'bMI',
    'bodyFatRate',
    'fatRate',
    'fFM',
    'muscleRate',
    'muscleMass',
    'subcutaneousFat',
    'bodyWater',
    'waterContent',
    'skeletalMuscleRate',
    'boneMass',
    'proteinProportion',
    'proteinMass',
    'basalMetabolicRate',
  ],
};

/** Shared SDK snapshots can contain every metric. Display each in its owning section. */
export function measurementReading(
  records: Record<string, DeviceRecord>,
  kind: MeasurementKind,
): { record: DeviceRecord; rows: ReturnType<typeof readings> } | undefined {
  const labels = new Set(measurementFields[kind].map(key => fields[key][0]));
  if (kind === 'glucose') labels.add('Glucose risk reported by band');
  const timestamp = (record: DeviceRecord) =>
    typeof record.recordedAt === 'number' && Number.isFinite(record.recordedAt)
      ? record.recordedAt
      : 0;
  const candidates = Object.entries(records).sort(
    ([aKind, a], [bKind, b]) =>
      timestamp(b) - timestamp(a) ||
      Number(bKind === kind) - Number(aKind === kind),
  );
  for (const [, record] of candidates) {
    const rows = readings(record).filter(row => labels.has(row.label));
    if (rows.length) return { record, rows };
  }
  return undefined;
}
export function clock(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(
    minute % 60,
  ).padStart(2, '0')}`;
}
export function parseClock(value: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
    throw new Error('Enter a time as HH:MM, for example 09:00.');
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}
export function recordTime(record: DeviceRecord): string {
  const timestamp = record.timeStamp ?? record.timestamp;
  if (typeof timestamp === 'number' && timestamp > 0)
    return new Date(timestamp * 1000).toLocaleString();
  const time = (record.timeBean ?? record.startTime) as
    | DeviceRecord
    | undefined;
  if (time && typeof time === 'object')
    return `${time.year ?? ''}-${String(time.month ?? '').padStart(
      2,
      '0',
    )}-${String(time.day ?? '').padStart(2, '0')} ${String(
      time.hour ?? 0,
    ).padStart(2, '0')}:${String(time.minute ?? 0).padStart(2, '0')}`;
  return (
    [record.date, record.clock].filter(Boolean).join(' ') || 'Time not supplied'
  );
}
export function asRecords(value: unknown): DeviceRecord[] {
  return Array.isArray(value)
    ? (value.filter(v => v && typeof v === 'object') as DeviceRecord[])
    : [];
}

export type HistoryMetricKind =
  | 'temperature'
  | 'hrv'
  | 'oxygen'
  | 'bloodPressure'
  | 'stress'
  | 'glucose'
  | 'bloodComponents';

function hasValidMetric(
  values: DeviceRecord | undefined,
  kind: HistoryMetricKind,
) {
  if (!values) return false;
  if (kind === 'bloodPressure') {
    const sys = values.systolic;
    const dia = values.diastolic;
    return (
      typeof sys === 'number' &&
      Number.isFinite(sys) &&
      sys > 0 &&
      sys <= 300 &&
      typeof dia === 'number' &&
      Number.isFinite(dia) &&
      dia > 0 &&
      dia <= 200
    );
  }
  if (kind === 'bloodComponents') {
    const nested = values.bloodComponents;
    return Boolean(
      nested && typeof nested === 'object' && !Array.isArray(nested),
    );
  }
  const max =
    kind === 'hrv'
      ? 254
      : kind === 'oxygen' || kind === 'stress'
      ? 100
      : kind === 'glucose'
      ? 100
      : 60;
  const reading = values[kind];
  return (
    typeof reading === 'number' &&
    Number.isFinite(reading) &&
    reading > 0 &&
    reading <= max
  );
}

export function latestMetricReading(
  value: unknown,
  kind: HistoryMetricKind,
): DeviceRecord | undefined {
  let latest: DeviceRecord | undefined;
  for (const item of asRecords(value)) {
    const values = item.values as DeviceRecord | undefined;
    if (!hasValidMetric(values, kind)) continue;
    const date = String(item.date ?? '');
    const itemClock = String(item.clock ?? '');
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(itemClock)
    )
      continue;
    const at = new Date(`${date}T${itemClock}`).getTime();
    if (
      !Number.isFinite(at) ||
      new Date(at).getDate() !== Number(date.slice(8, 10))
    )
      continue;
    if (!latest || at > Number(latest.recordedAt))
      latest = { ...values, recordedAt: at, source: 'recorded' };
  }
  return latest;
}
