export type EcgPhase =
  | 'idle'
  | 'preparing'
  | 'recording'
  | 'stopping'
  | 'complete'
  | 'cancelled'
  | 'error';
export type EcgData = {
  samples: (number | null)[];
  progress: number;
  contact: boolean;
  heartRate?: number;
  hrv?: number;
  sampleRate?: number;
  drawFrequency?: number;
  sampleEnd?: number;
  durationSeconds?: number;
  sampleCount?: number;
  recordedAt?: number;
  sessionId?: number;
};
export type EcgState = {
  phase: EcgPhase;
  data: EcgData;
  elapsedSeconds: number;
  error: string;
};
export const emptyEcgState = (): EcgState => ({
  phase: 'idle',
  data: { samples: [], progress: 0, contact: true },
  elapsedSeconds: 0,
  error: '',
});

export function ecgData(value: unknown): EcgData | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  if (data.kind !== 'ecg') return undefined;
  const positive = (key: string, maximum = Number.MAX_SAFE_INTEGER) =>
    typeof data[key] === 'number' &&
    Number.isFinite(data[key]) &&
    data[key] > 0 &&
    data[key] <= maximum
      ? (data[key] as number)
      : undefined;
  return {
    samples: Array.isArray(data.samples)
      ? data.samples
          .slice(-600)
          .map(sample =>
            typeof sample === 'number' &&
            Number.isInteger(sample) &&
            sample >= -2147483648 &&
            sample < 2147483647
              ? sample
              : null,
          )
      : [],
    progress:
      typeof data.progress === 'number' && Number.isFinite(data.progress)
        ? Math.max(0, Math.min(100, data.progress))
        : 0,
    contact: data.state === 'contact',
    heartRate: positive('heartRate', 254),
    hrv: positive('hrv', 254),
    sampleRate: positive('sampleRate', 5000),
    drawFrequency: positive('drawFrequency', 5000),
    sampleEnd: positive('sampleEnd', 30000),
    durationSeconds: positive('durationSeconds', 3600),
    sampleCount: positive('sampleCount', 30000),
    recordedAt: positive('recordedAt'),
    sessionId: positive('sessionId'),
  };
}

/** Bounded preview with extrema retained in order and gaps never bridged. */
export function ecgPreview(
  samples: (number | null)[],
  maximum = 180,
): (number | null)[] {
  if (maximum < 2) return [];
  if (samples.length <= maximum) return samples;
  const buckets = Math.floor(maximum / 2);
  const result: (number | null)[] = [];
  for (let bucket = 0; bucket < buckets; bucket++) {
    const start = Math.floor((bucket * samples.length) / buckets);
    const end = Math.floor(((bucket + 1) * samples.length) / buckets);
    let min = start,
      max = start,
      gap = false;
    for (let index = start; index < end; index++) {
      if (samples[index] === null) {
        gap = true;
        break;
      }
      if (samples[index]! < samples[min]!) min = index;
      if (samples[index]! > samples[max]!) max = index;
    }
    if (gap) result.push(null);
    else {
      result.push(samples[Math.min(min, max)]);
      if (min !== max) result.push(samples[Math.max(min, max)]);
    }
  }
  return result;
}

export function ecgClock(seconds: number) {
  const value = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(
    value % 60,
  ).padStart(2, '0')}`;
}
