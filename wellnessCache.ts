import type { WellnessResponse } from './wellnessProtocol';
import type { DashboardResponse } from './valdusSync';

export interface WellnessScoreStore {
  getWellnessScores(owner: string, device: string): Promise<string | null>;
  saveWellnessScores(
    owner: string,
    device: string,
    result: string,
  ): Promise<void>;
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function isDashboardResponse(
  value: unknown,
): value is DashboardResponse {
  if (!record(value)) return false;
  const r = value.recovery,
    st = value.strain,
    sl = value.sleep,
    dc = value.deviceCapabilities;
  if (!record(r) || !record(st) || !record(sl) || !record(dc)) return false;
  if (
    !score(r.score) ||
    !['green', 'yellow', 'red', 'unknown'].includes(String(r.zone)) ||
    typeof r.illnessAlert !== 'boolean' ||
    typeof r.insight !== 'string'
  )
    return false;
  if (
    !(
      st.score === null ||
      (typeof st.score === 'number' &&
        Number.isFinite(st.score) &&
        st.score >= 0 &&
        st.score <= 21)
    ) ||
    !Array.isArray(st.targetRange) ||
    !record(st.zonesMinutes) ||
    typeof st.calories !== 'number'
  )
    return false;
  if (
    typeof sl.totalMinutes !== 'number' ||
    typeof sl.needMinutes !== 'number' ||
    typeof sl.efficiencyPercent !== 'number' ||
    typeof sl.restorativeMinutes !== 'number' ||
    typeof sl.recommendedBedtime !== 'string' ||
    !Array.isArray(sl.stages)
  )
    return false;
  if (
    typeof dc.hasGps !== 'boolean' ||
    typeof dc.hasEcg !== 'boolean' ||
    typeof dc.hasTemp !== 'boolean'
  )
    return false;
  return true;
}
const score = (value: unknown) =>
  value === null ||
  (typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 100);
export function isWellnessResponse(value: unknown): value is WellnessResponse {
  if (
    !record(value) ||
    typeof value.algorithmVersion !== 'string' ||
    typeof value.interpretation !== 'string' ||
    typeof value.day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value.day)
  )
    return false;
  for (const key of ['readiness', 'sleep', 'stress']) {
    const metric = value[key];
    if (
      !record(metric) ||
      !score(metric.score) ||
      typeof metric.status !== 'string'
    )
      return false;
    if (
      metric.activeComponents !== undefined &&
      (!Array.isArray(metric.activeComponents) ||
        !metric.activeComponents.every(
          item =>
            record(item) &&
            typeof item.name === 'string' &&
            typeof item.score === 'number' &&
            score(item.score) &&
            typeof item.normalizedWeight === 'number' &&
            Number.isFinite(item.normalizedWeight),
        ))
    )
      return false;
  }
  const readiness = value.readiness as Record<string, unknown>;
  if (
    !Array.isArray(readiness.activeComponents) ||
    !Array.isArray(readiness.missingData) ||
    !Array.isArray(readiness.missingSensors)
  )
    return false;
  if (
    !readiness.missingData.every(
      item =>
        record(item) &&
        typeof item.component === 'string' &&
        typeof item.reason === 'string',
    ) ||
    !readiness.missingSensors.every(
      item =>
        record(item) &&
        typeof item.sensor === 'string' &&
        typeof item.reason === 'string',
    )
  )
    return false;
  const sleep = value.sleep as Record<string, unknown>,
    stress = value.stress as Record<string, unknown>;
  for (const key of ['durationMinutes', 'targetMinutes', 'sleepEfficiency']) {
    if (
      sleep[key] !== undefined &&
      (typeof sleep[key] !== 'number' || !Number.isFinite(sleep[key]))
    )
      return false;
  }
  if (stress.label !== undefined && typeof stress.label !== 'string')
    return false;
  if (
    value.skinTemperature != null &&
    (!record(value.skinTemperature) ||
      !scoreTemperature(value.skinTemperature.deltaCelsius))
  )
    return false;
  return true;
}
const scoreTemperature = (value: unknown) =>
  value === null || (typeof value === 'number' && Number.isFinite(value));

/** One account/device session: offline restore cannot overwrite a fresh network response. */
export type ScorePayload = WellnessResponse | DashboardResponse;

export class WellnessScoreSession {
  private disposed = false;
  private fresh = false;
  private flight?: Promise<void>;
  constructor(
    private readonly options: {
      owner: string;
      device: string;
      store?: WellnessScoreStore;
      fetch: () => Promise<ScorePayload>;
      publish: (value: ScorePayload, cached: boolean) => void;
      error: (message: string) => void;
    },
  ) {}

  async restore() {
    try {
      const raw = await this.options.store?.getWellnessScores(
        this.options.owner,
        this.options.device,
      );
      if (!raw || this.disposed || this.fresh) return;
      const entry: unknown = JSON.parse(raw);
      if (
        record(entry) &&
        entry.version === 1 &&
        entry.owner === this.options.owner &&
        entry.device === this.options.device &&
        typeof entry.savedAt === 'number' &&
        Number.isFinite(entry.savedAt) &&
        (isDashboardResponse(entry.result) || isWellnessResponse(entry.result))
      ) {
        this.options.publish(entry.result, true);
      }
    } catch {
      /* A bad cache must not block a network refresh. */
    }
  }

  refresh(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.flight) return this.flight;
    const work = async () => {
      try {
        const result = await this.options.fetch();
        if (this.disposed) return;
        if (!isDashboardResponse(result) && !isWellnessResponse(result))
          throw new Error('The server returned an incomplete score response.');
        this.fresh = true;
        this.options.publish(result, false);
        try {
          await this.options.store?.saveWellnessScores(
            this.options.owner,
            this.options.device,
            JSON.stringify(result),
          );
        } catch {
          if (!this.disposed)
            this.options.error(
              'Scores updated, but could not be saved for offline use.',
            );
        }
      } catch (failure) {
        if (!this.disposed)
          this.options.error(
            failure instanceof Error ? failure.message : String(failure),
          );
      }
    };
    this.flight = work().finally(() => {
      this.flight = undefined;
    });
    return this.flight;
  }

  dispose() {
    this.disposed = true;
  }
}
