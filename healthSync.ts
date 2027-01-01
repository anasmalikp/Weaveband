import type { Capabilities, DeviceRecord } from './health';
import {
  recentSleepRecords,
  type SleepReport,
  type SleepRecord,
} from './sleep';

export type HealthCache = {
  version: 1;
  address: string;
  datasets: Record<string, DeviceRecord[]>;
  checkpoints: Record<string, number>;
  activity?: { steps: number; distance: number; calories: number };
  activityAt?: number;
  battery?: {
    isPercent: boolean;
    value: number;
    powerMode: number;
    low: boolean;
  };
  sleepDays?: number;
  capabilities?: Capabilities;
  lastSuccessAt?: number;
};
export type SyncStatus = {
  phase: 'idle' | 'syncing' | 'success' | 'error';
  message: string;
  progress?: number;
  stage?: string;
};
export interface SharedHistoryReader {
  daily(
    capabilities: Capabilities,
    checkpoint?: number,
  ): Promise<DeviceRecord[]>;
  sleep(capabilities: Capabilities, checkpoint?: number): Promise<SleepReport>;
}
export interface SyncBand {
  getFeatures(): Promise<Capabilities>;
  readBattery(): Promise<NonNullable<HealthCache['battery']>>;
  readActivity(): Promise<NonNullable<HealthCache['activity']>>;
  readSleep(): Promise<SleepReport>;
  readSleepDay?(day: number): Promise<SleepReport>;
  deviceCommand(action: string, options: DeviceRecord): Promise<unknown>;
  getHealthCache(address: string): Promise<HealthCache | null>;
  saveHealthCache(address: string, cache: HealthCache): Promise<void>;
}
export const emptyHealthCache = (address: string): HealthCache => ({
  version: 1,
  address,
  datasets: {},
  checkpoints: {},
});

/** The SDK supports selected-day reads, not a documented durable package cursor. */
export function syncDays(
  checkpoint: number | undefined,
  retention: number,
  now = Date.now(),
): number[] | undefined {
  if (
    !checkpoint ||
    checkpoint > now ||
    !Number.isFinite(retention) ||
    retention < 1
  )
    return undefined;
  const day = (at: number) => {
    const d = new Date(at);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  };
  const count = Math.round((day(now) - day(checkpoint)) / 86400000) + 2;
  if (count >= retention) return undefined;
  return Array.from({ length: count }, (_, offset) => offset);
}

// Keys use the band's recording date/time, never a transfer's day offset or array index.
function recordKey(record: DeviceRecord, sleep: boolean): string {
  if (sleep) {
    if (
      typeof record.date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(record.date)
    )
      throw new Error(
        'A sleep record has no stable recording date. Existing records were kept.',
      );
    return JSON.stringify([record.date, record.start]);
  }
  const timestamp = record.timeStamp ?? record.timestamp;
  if (
    typeof timestamp === 'number' &&
    Number.isFinite(timestamp) &&
    timestamp > 0
  )
    return JSON.stringify([record.kind, timestamp]);
  if (
    typeof record.date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(record.date) ||
    typeof record.clock !== 'string' ||
    !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(record.clock)
  )
    throw new Error(
      'A history record has no recording time. Existing records were kept.',
    );
  return JSON.stringify([
    record.kind,
    record.date,
    record.clock.length === 5 ? record.clock + ':00' : record.clock,
  ]);
}
export function mergeHistory(
  previous: DeviceRecord[],
  incoming: DeviceRecord[],
  sleep = false,
) {
  const rows = new Map<string, DeviceRecord>();
  for (const record of [...previous, ...incoming]) {
    const key = recordKey(record, sleep);
    const prior = rows.get(key);
    rows.set(key, {
      ...prior,
      ...record,
      ...(typeof prior?.recordedAtUtc === 'string'
        ? {
            recordedAtUtc: prior.recordedAtUtc,
            utcOffsetMinutes: prior.utcOffsetMinutes,
            timestampConfidence: prior.timestampConfidence,
            sourceLocal: prior.sourceLocal,
            ...(sleep && typeof prior.startAtUtc === 'string'
              ? {
                  startAtUtc: prior.startAtUtc,
                  endAtUtc:
                    typeof record.endAtUtc === 'string' &&
                    typeof record.utcOffsetMinutes === 'number' &&
                    typeof prior.utcOffsetMinutes === 'number'
                      ? new Date(
                          Date.parse(record.endAtUtc) +
                            (record.utcOffsetMinutes - prior.utcOffsetMinutes) *
                              60000,
                        ).toISOString()
                      : prior.endAtUtc,
                }
              : {}),
          }
        : {}),
      ...(sleep ? { id: 'sleep:' + key } : {}),
      ...(record.values && typeof record.values === 'object'
        ? {
            values: {
              ...(prior?.values as DeviceRecord),
              ...(record.values as DeviceRecord),
            },
          }
        : {}),
    });
  }
  return [...rows.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, row]) => row);
}
export function cachedSleep(
  cache: HealthCache,
  now = Date.now(),
): SleepReport | undefined {
  if (!cache.datasets.sleep) return undefined;
  const today = new Date(now);
  const day = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return {
    days: cache.sleepDays ?? 3,
    truncated: false,
    records: recentSleepRecords(
      cache.datasets.sleep.map(row => {
        const date = String(row.date);
        const at = Date.parse(`${date}T00:00:00Z`);
        return {
          ...row,
          dayOffset: Math.max(0, Math.round((day - at) / 86400000)),
        } as SleepRecord;
      }),
      new Date(now),
    ),
  };
}
export function cachedHistory(cache?: HealthCache): DeviceRecord[] {
  return cache
    ? Object.entries(cache.datasets)
        .filter(([key]) => key !== 'sleep')
        .flatMap(([, rows]) => rows)
    : [];
}

/** One flight covers all triggers and occupies the same queue as user BLE commands. */
export class HealthSync {
  private flight?: Promise<void>;
  private flightEpoch = 0;
  private epoch = 0;
  private cache: HealthCache;
  private transfer?: {
    epoch: number;
    stage: string;
    start: number;
    span: number;
    last: number;
  };

  /** SDK progress within the currently owned history stage; never an invented timer. */
  reportProgress(value: number) {
    const transfer = this.transfer;
    if (
      !transfer ||
      transfer.epoch !== this.epoch ||
      !this.options.ready() ||
      !Number.isFinite(value)
    )
      return;
    const progress = Math.max(
      transfer.last,
      Math.round(
        transfer.start +
          (transfer.span * Math.max(0, Math.min(99, value))) / 100,
      ),
    );
    transfer.last = progress;
    this.options.status({
      phase: 'syncing',
      message: `Syncing ${transfer.stage}…`,
      stage: transfer.stage,
      progress,
    });
  }
  constructor(
    private readonly options: {
      address: string;
      band: SyncBand;
      exclusive: (work: () => Promise<void>) => Promise<void>;
      ready: () => boolean;
      yieldRequested?: () => boolean;
      publish: (cache: HealthCache) => void;
      status: (status: SyncStatus) => void;
    },
  ) {
    this.cache = emptyHealthCache(options.address);
  }

  async restore() {
    const cache = await this.options.band.getHealthCache(this.options.address);
    if (
      cache &&
      (cache.version !== 1 ||
        cache.address !== this.options.address ||
        !cache.datasets ||
        !cache.checkpoints ||
        Object.values(cache.datasets).some(rows => !Array.isArray(rows)))
    )
      throw new Error(
        'Saved health data could not be opened safely. It has been kept on this phone.',
      );
    if (cache?.version === 1 && cache.address === this.options.address) {
      this.cache = cache;
      this.options.publish(cache);
    }
  }

  cancel(message = 'Band disconnected. Saved readings are still available.') {
    this.epoch++;
    this.transfer = undefined;
    this.options.status({ phase: 'error', message });
  }

  sync(sharedHistory?: SharedHistoryReader): Promise<void> {
    if (this.flight) {
      if (this.flightEpoch === this.epoch) return this.flight;
      return this.flight.then(() => this.sync(sharedHistory));
    }
    const epoch = this.epoch;
    this.flightEpoch = epoch;
    const valid = () => {
      if (epoch !== this.epoch || !this.options.ready())
        throw new Error(
          'Band unavailable. Saved readings are still available.',
        );
    };
    this.options.status({
      phase: 'syncing',
      message: 'Syncing with your band…',
      progress: 0,
      stage: 'Preparing',
    });
    const task = this.options
      .exclusive(async () => {
        valid();
        const startedAt = Date.now();
        const save = async (next: HealthCache) => {
          valid();
          // Native encrypted commit persists the records AND their checkpoint together.
          await this.options.band.saveHealthCache(this.options.address, next);
          this.cache = next;
          if (epoch !== this.epoch) return;
          this.options.publish(next);
        };
        const band = this.options.band;
        const capabilities = await band.getFeatures();
        valid();
        if (
          JSON.stringify(this.cache.capabilities) !==
          JSON.stringify(capabilities)
        )
          await save({ ...this.cache, capabilities });
        const steps: Array<[string, () => Promise<unknown>]> = [
          ['battery', () => band.readBattery()],
          ['activity', () => band.readActivity()],
          ['daily', () => band.deviceCommand('dailyHistory', {})],
          ['sleep', () => band.readSleep()],
        ];
        const readWindow = async (
          dataset: string,
          read: (day?: number) => Promise<unknown>,
        ) => {
          const days =
            capabilities.singleDayHistory === true
              ? syncDays(
                  this.cache.checkpoints[dataset],
                  Number(capabilities.historyDays),
                  startedAt,
                )
              : undefined;
          if (!days) return read();
          let rows: DeviceRecord[] = [];
          let sleepDays = Number(capabilities.historyDays);
          for (const day of days) {
            valid();
            const result = await read(day);
            const report = result as SleepReport;
            const batch = dataset === 'sleep' ? report?.records : result;
            if (
              !Array.isArray(batch) ||
              (dataset === 'sleep' && report.truncated)
            )
              throw new Error(
                `Incomplete ${dataset} history. Saved records were kept.`,
              );
            rows = mergeHistory(rows, batch, dataset === 'sleep');
            if (dataset === 'sleep') sleepDays = report.days;
          }
          return dataset === 'sleep'
            ? { records: rows, days: sleepDays, truncated: false }
            : rows;
        };
        steps[2][1] = sharedHistory
          ? () =>
              sharedHistory.daily(capabilities, this.cache.checkpoints.daily)
          : () =>
              readWindow('daily', day =>
                band.deviceCommand(
                  'dailyHistory',
                  day === undefined ? {} : { day },
                ),
              );
        if (sharedHistory)
          steps[3][1] = () =>
            sharedHistory.sleep(capabilities, this.cache.checkpoints.sleep);
        else if (band.readSleepDay)
          steps[3][1] = () =>
            readWindow('sleep', day =>
              day === undefined ? band.readSleep() : band.readSleepDay!(day),
            );
        // Protocols 3/5 bundle these metrics in origin history. A live sensor capability
        // alone does not establish support for a separate all-day history command.
        const bundled = [3, 5].includes(
          Number(capabilities.originProtocolVersion),
        );
        for (const kind of ['hrv', 'oxygen', 'temperature']) {
          if (!bundled && capabilities[`${kind}History`] === true)
            steps.push([
              kind,
              () =>
                readWindow(kind, day =>
                  band.deviceCommand('metricHistory', {
                    kind,
                    ...(day === undefined ? {} : { day }),
                  }),
                ),
            ]);
        }
        if (capabilities.manualHistory === true)
          steps.push(['manual', () => band.deviceCommand('manualHistory', {})]);
        let completed = 0;
        for (const [dataset, read] of steps) {
          valid();
          if (this.options.yieldRequested?.()) {
            this.options.status({
              phase: 'idle',
              message: 'Sync paused for your band action. Pull down to resume.',
            });
            return;
          }
          this.options.status({
            phase: 'syncing',
            message: `Syncing ${dataset}…`,
            progress: Math.round((completed / steps.length) * 100),
            stage: dataset,
          });
          this.transfer = {
            epoch,
            stage: dataset,
            start: Math.round((completed / steps.length) * 100),
            span: 100 / steps.length,
            last: Math.round((completed / steps.length) * 100),
          };
          const value = await read();
          if (this.transfer?.epoch === epoch) this.transfer = undefined;
          valid();
          const at = Date.now();
          let next = {
            ...this.cache,
            checkpoints: { ...this.cache.checkpoints, [dataset]: at },
          };
          if (dataset === 'activity')
            next = {
              ...next,
              activity: value as HealthCache['activity'],
              activityAt: at,
            };
          else if (dataset === 'battery')
            next = { ...next, battery: value as HealthCache['battery'] };
          else {
            const report = value as SleepReport;
            const rows = dataset === 'sleep' ? report?.records : value;
            if (
              !Array.isArray(rows) ||
              (dataset === 'sleep' && report.truncated)
            )
              throw new Error(
                `Incomplete ${dataset} history. Previously saved readings were kept.`,
              );
            next = {
              ...next,
              ...(dataset === 'sleep' ? { sleepDays: report.days } : {}),
              datasets: {
                ...next.datasets,
                [dataset]: mergeHistory(
                  next.datasets[dataset] ?? [],
                  rows,
                  dataset === 'sleep',
                ),
              },
            };
          }
          await save(next);
          completed++;
          this.options.status({
            phase: 'syncing',
            message: `Saved ${dataset}`,
            stage: dataset,
            progress: Math.round((completed / steps.length) * 100),
          });
        }
        valid();
        await save({ ...this.cache, lastSuccessAt: Date.now() });
        valid();
        this.options.status({
          phase: 'success',
          message: 'Your band is up to date.',
          progress: 100,
        });
      })
      .catch(error => {
        if (epoch === this.epoch)
          this.options.status({
            phase: 'error',
            message: error instanceof Error ? error.message : String(error),
          });
      });
    this.flight = task.finally(() => {
      if (this.transfer?.epoch === epoch) this.transfer = undefined;
      this.flight = undefined;
    });
    return this.flight;
  }
}
