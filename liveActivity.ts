export type LiveActivity = {
  steps: number;
  distance: number;
  calories: number;
};

const ACTIVE_DELAY = 15_000;
const IDLE_DELAY = 60_000;

/** One lightweight read at a time; the caller starts/stops this with screen visibility. */
export class LiveActivityPoller {
  private timer?: ReturnType<typeof setTimeout>;
  private running = false;
  private inFlight = false;
  private generation = 0;
  private unchanged = 0;
  private failures = 0;
  private previousSteps?: number;

  constructor(
    private readonly options: {
      read: () => Promise<LiveActivity | undefined>;
      currentSteps: () => number | undefined;
      publish: (value: LiveActivity) => void;
    },
  ) {}

  start() {
    if (this.running) return;
    this.running = true;
    this.generation++;
    this.unchanged = 0;
    this.failures = 0;
    this.previousSteps = undefined;
    this.schedule(ACTIVE_DELAY);
  }

  stop() {
    this.running = false;
    this.generation++;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private schedule(delay: number) {
    if (!this.running) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.tick().catch(() => {});
    }, delay);
  }

  private async tick() {
    if (!this.running) return;
    if (this.inFlight) {
      this.schedule(ACTIVE_DELAY);
      return;
    }
    const generation = this.generation;
    this.inFlight = true;
    let delay = ACTIVE_DELAY;
    try {
      const value = await this.options.read();
      if (!this.running || generation !== this.generation) return;
      // Busy/recently refreshed: defer without adding work to the command queue.
      if (value === undefined) return;
      if (
        !Number.isInteger(value.steps) ||
        value.steps < 0 ||
        !Number.isFinite(value.distance) ||
        value.distance < 0 ||
        !Number.isFinite(value.calories) ||
        value.calories < 0
      )
        throw new Error('Invalid activity response');
      const previous = this.previousSteps ?? this.options.currentSteps();
      this.unchanged = value.steps === previous ? this.unchanged + 1 : 0;
      this.previousSteps = value.steps;
      this.failures = 0;
      delay = this.unchanged >= 2 ? IDLE_DELAY : ACTIVE_DELAY;
      this.options.publish(value);
    } catch {
      // Quiet exponential backoff, capped at one read per five minutes.
      this.failures++;
      delay = Math.min(300_000, 30_000 * 2 ** Math.min(4, this.failures - 1));
    } finally {
      this.inFlight = false;
      if (this.running && generation === this.generation) this.schedule(delay);
    }
  }
}
