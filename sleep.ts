export type SleepRecord = {
  id: string;
  date: string;
  dayOffset: number;
  start: string | null;
  end: string | null;
  totalMinutes: number;
  deepMinutes: number;
  lightMinutes: number;
  wakeCount: number;
  quality: number;
  stageLine?: string;
  stageSeconds?: number;
  awakeMinutes?: number;
  stageFormat?: 'precision' | 'standard';
};
export type SleepReport = {
  records: SleepRecord[];
  days: number;
  truncated: boolean;
};
export function formatDuration(minutes: number) {
  const value = Math.max(0, Math.round(minutes));
  const hours = Math.floor(value / 60);
  return hours ? `${hours}h ${value % 60}m` : `${value}m`;
}
export function sortSleepRecords(records: SleepRecord[]) {
  return [...records].sort(
    (a, b) =>
      a.dayOffset - b.dayOffset || (b.start ?? '').localeCompare(a.start ?? ''),
  );
}
export function formatSleepDate(record: SleepRecord) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(record.date)) {
    const date = new Date(`${record.date}T12:00:00`);
    if (!Number.isNaN(date.getTime())) {
      return date.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
    }
  }
  return (
    record.date ||
    (record.dayOffset === 0 ? 'Today' : `${record.dayOffset} days ago`)
  );
}

export type SleepStage = 'awake' | 'rem' | 'light' | 'deep';
export type SleepSegment = {
  stage: SleepStage;
  start: number;
  minutes: number;
};

// SDK precision codes: 0 deep, 1 light, 2 REM, 3 restless, 4 awake.
// Standard five-minute codes: 0 light, 1 deep, 2 awake.
export function sleepSegments(record?: SleepRecord): SleepSegment[] {
  if (!record?.stageLine || ![60, 300].includes(record.stageSeconds ?? 0))
    return [];
  const precision =
    record.stageFormat === 'precision' ||
    (!record.stageFormat && record.stageSeconds === 60);
  if (
    !(precision ? /^[0-4]{1,2880}$/ : /^[0-2]{1,576}$/).test(record.stageLine)
  )
    return [];
  const codes: Record<string, SleepStage> = precision
    ? { '0': 'deep', '1': 'light', '2': 'rem', '3': 'awake', '4': 'awake' }
    : { '0': 'light', '1': 'deep', '2': 'awake' };
  const minutes = record.stageSeconds! / 60;
  const result: SleepSegment[] = [];
  for (const [index, code] of [...record.stageLine].entries()) {
    const stage = codes[code];
    const last = result.at(-1);
    if (last?.stage === stage) last.minutes += minutes;
    else result.push({ stage, start: index * minutes, minutes });
  }
  return result;
}

export function sleepWindowMinutes(record?: SleepRecord): number | undefined {
  if (
    !record?.start ||
    !record.end ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(record.start) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(record.end)
  )
    return undefined;
  const minute = (value: string) =>
    Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  const span = (minute(record.end) - minute(record.start) + 1440) % 1440;
  return span > 0 ? span : undefined;
}

export type SleepPeriod = 'D' | 'W' | 'M' | '6M';
export function sleepPeriodData(
  records: SleepRecord[],
  period: SleepPeriod,
  selected?: SleepRecord,
) {
  const anchor = selected ?? records[0];
  const dateKey = (value: Date) =>
    `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(
      2,
      '0',
    )}-${String(value.getDate()).padStart(2, '0')}`;
  const parsed =
    anchor && /^\d{4}-\d{2}-\d{2}$/.test(anchor.date)
      ? new Date(`${anchor.date}T12:00:00`)
      : undefined;
  if (
    !parsed ||
    Number.isNaN(parsed.getTime()) ||
    dateKey(parsed) !== anchor?.date
  )
    return [];
  const length =
    period === 'W' ? 7 : period === 'M' ? 30 : period === '6M' ? 6 : 1;
  return Array.from({ length }, (_, index) => {
    const day = new Date(parsed);
    if (period === '6M')
      day.setFullYear(
        parsed.getFullYear(),
        parsed.getMonth() - (length - 1 - index),
        1,
      );
    else day.setDate(parsed.getDate() - (length - 1 - index));
    const key = dateKey(day);
    const sessions = records.filter(record =>
      period === '6M'
        ? record.date.slice(0, 7) === key.slice(0, 7)
        : record.date === key,
    );
    const days = new Set(sessions.map(record => record.date)).size;
    const total = sessions.reduce(
      (sum, record) => sum + record.totalMinutes,
      0,
    );
    return {
      key,
      sessions,
      days,
      minutes: days ? total / days : undefined,
      label:
        period === '6M'
          ? day.toLocaleDateString(undefined, { month: 'short' })
          : period === 'W'
          ? day.toLocaleDateString(undefined, { weekday: 'narrow' })
          : String(day.getDate()),
    };
  });
}
