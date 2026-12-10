import type { DeviceRecord } from './health';

export type HeartPoint = { at: number; bpm: number; clock: string };
export type HeartHour = HeartPoint & {
  low: number;
  high: number;
  count: number;
};
export function dailyHeartSummary(points: HeartPoint[], now = new Date()) {
  const start = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const end = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
  ).getTime();
  const today = points.filter(
    point =>
      point.at >= start &&
      point.at < end &&
      Number.isFinite(point.bpm) &&
      point.bpm > 0 &&
      point.bpm < 255,
  );
  const hours = new Map<number, HeartPoint[]>();
  for (const point of today) {
    const hour = new Date(point.at).getHours();
    hours.set(hour, [...(hours.get(hour) ?? []), point]);
  }
  const summary: HeartHour[] = [...hours.entries()]
    .sort(([a], [b]) => a - b)
    .map(([hour, samples]) => ({
      at: new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        hour,
        30,
      ).getTime(),
      clock: `${String(hour).padStart(2, '0')}:00 – ${String(hour + 1).padStart(
        2,
        '0',
      )}:00`,
      bpm: Math.round(
        samples.reduce((total, point) => total + point.bpm, 0) / samples.length,
      ),
      low: Math.min(...samples.map(point => point.bpm)),
      high: Math.max(...samples.map(point => point.bpm)),
      count: samples.length,
    }));
  return { start, end, today, summary };
}
export type AutomaticHeartState = {
  points: HeartPoint[];
  monitoring?: DeviceRecord;
  syncedAt?: number;
  syncing: boolean;
  error: string;
};

/** The chart uses actual recording times, including gaps between readings. */
export function heartPointAtPosition(
  points: HeartPoint[],
  x: number,
  width: number,
): HeartPoint | undefined {
  if (
    !points.length ||
    !Number.isFinite(x) ||
    !Number.isFinite(width) ||
    width <= 16
  )
    return undefined;
  if (points.length === 1) return points[0];
  const fraction = Math.max(0, Math.min(1, (x - 8) / (width - 16)));
  const target =
    points[0].at + fraction * (points[points.length - 1].at - points[0].at);
  let nearest = points[0];
  for (const point of points) {
    if (Math.abs(point.at - target) < Math.abs(nearest.at - target))
      nearest = point;
  }
  return nearest;
}
export function savedHeartPoints(records: DeviceRecord[]): HeartPoint[] {
  const unique = new Map<number, HeartPoint>();
  for (const record of records) {
    const values = record.values as DeviceRecord | undefined;
    const bpm = values?.heartRate ?? record.heartRate;
    if (
      typeof bpm !== 'number' ||
      !Number.isFinite(bpm) ||
      bpm <= 0 ||
      bpm >= 255
    )
      continue;
    const date =
      typeof record.date === 'string' ? record.date.slice(0, 10) : '';
    const clock = typeof record.clock === 'string' ? record.clock : '';
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(clock)
    )
      continue;
    const at = new Date(`${date}T${clock}`).getTime();
    if (!Number.isFinite(at)) continue;
    const parsed = new Date(at);
    if (
      parsed.getFullYear() !== Number(date.slice(0, 4)) ||
      parsed.getMonth() + 1 !== Number(date.slice(5, 7)) ||
      parsed.getDate() !== Number(date.slice(8, 10))
    )
      continue;
    unique.set(at, { at, bpm: Math.round(bpm), clock: clock.slice(0, 5) });
  }
  return [...unique.values()].sort((a, b) => a.at - b.at).slice(-300);
}
export function monitoringLabel(setting?: DeviceRecord) {
  if (!setting) return 'Monitoring interval not reported';
  if (setting.switchOpen === false) return 'Automatic monitoring is off';
  if (setting.switchOpen !== true) return 'Monitoring status not reported';
  const minutes = Number(setting.measureInterval);
  return minutes > 0 && Number.isFinite(minutes)
    ? `Automatic monitoring · every ${minutes} minutes`
    : 'Automatic monitoring is on';
}
