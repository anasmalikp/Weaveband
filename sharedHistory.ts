import { syncDays, type SharedHistoryReader } from './healthSync';
import type { Capabilities, DeviceRecord } from './health';
import type { SleepReport } from './sleep';
import {
  rawHistoryDays,
  type RawOriginBlock,
  type RawSleepSession,
} from './valdusSync';

export interface SharedHistoryNative {
  deviceCommand(action: string, options: DeviceRecord): Promise<unknown>;
  readSharedSleepHistory(
    days: number,
  ): Promise<{ sleep: SleepReport; sleepSessions: RawSleepSession[] }>;
}
type OriginSnapshot = {
  daily: DeviceRecord[];
  originBlocks: RawOriginBlock[];
  days: number;
};

/** A single-flight snapshot belongs only to this band sync, never another selection. */
export class SharedHistory implements SharedHistoryReader {
  private origin?: Promise<OriginSnapshot>;
  private captured?: Promise<string | null>;
  private night?: Promise<{
    sleep: SleepReport;
    sleepSessions: RawSleepSession[];
  }>;
  constructor(
    private readonly options: {
      native: SharedHistoryNative;
      capturedAt: () => Promise<string | null>;
      current: () => boolean;
      now?: () => number;
    },
  ) {}
  private check() {
    if (!this.options.current())
      throw new Error('Band changed. History capture cancelled.');
  }
  private async window(capabilities: Capabilities, checkpoint?: number) {
    this.check();
    const now = this.options.now?.() ?? Date.now();
    const retention = Math.max(
      1,
      Math.min(7, Number(capabilities.historyDays) || 3),
    );
    const days = syncDays(checkpoint, retention, now);
    this.captured ??= this.options.capturedAt();
    const captured = await this.captured;
    this.check();
    return Math.min(
      retention,
      Math.max(
        days ? Math.max(...days) + 1 : retention,
        rawHistoryDays(captured, now),
      ),
    );
  }
  async daily(capabilities: Capabilities, checkpoint?: number) {
    this.check();
    this.origin ??= (async () => {
      const days = await this.window(capabilities, checkpoint);
      const value = (await this.options.native.deviceCommand(
        'sharedOriginHistory',
        { days },
      )) as OriginSnapshot;
      this.check();
      if (
        !value ||
        !Array.isArray(value.daily) ||
        !Array.isArray(value.originBlocks) ||
        value.days < days
      )
        throw new Error(
          'Incomplete shared health history. Saved readings were kept.',
        );
      return value;
    })();
    return (await this.origin).daily;
  }
  async sleep(capabilities: Capabilities, checkpoint?: number) {
    this.check();
    this.night ??= (async () => {
      const days = await this.window(capabilities, checkpoint);
      const value = await this.options.native.readSharedSleepHistory(days);
      this.check();
      if (
        !value ||
        !Array.isArray(value.sleep?.records) ||
        value.sleep.truncated ||
        !Array.isArray(value.sleepSessions) ||
        value.sleep.days < days
      )
        throw new Error(
          'Incomplete shared sleep history. Saved readings were kept.',
        );
      return value;
    })();
    return (await this.night).sleep;
  }
  async originBlocks() {
    this.check();
    if (!this.origin)
      throw new Error('Capture app health history before preparing uploads.');
    return (await this.origin).originBlocks;
  }
  async sleepSessions() {
    this.check();
    if (!this.night)
      throw new Error('Capture app sleep history before preparing uploads.');
    return (await this.night).sleepSessions;
  }
}
