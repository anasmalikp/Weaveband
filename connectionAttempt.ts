export type ConnectionStage =
  | 'permissions'
  | 'releasing'
  | 'connecting'
  | 'enabling'
  | 'authenticating'
  | 'restoring';

export const CONNECTION_DEADLINE_MS = 45_000;
export const SAVED_BAND_DEADLINE_MS = 8_000;

export async function loadSavedBandData<T>(work: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error('Loading saved band data timed out. Try syncing again.'),
        ),
      SAVED_BAND_DEADLINE_MS,
    );
  });
  try {
    return await Promise.race([Promise.resolve().then(work), deadline]);
  } finally {
    clearTimeout(timer!);
  }
}
export const connectionLabels: Record<ConnectionStage, string> = {
  permissions: 'Checking Bluetooth permissions…',
  releasing: 'Closing previous connection…',
  connecting: 'Connecting to band…',
  enabling: 'Enabling Bluetooth updates…',
  authenticating: 'Verifying band…',
  restoring: 'Loading saved band data…',
};

/** One deadline per attempt, with no polling or work after cancellation. */
export class ConnectionAttempt {
  stage: ConnectionStage = 'permissions';
  private active = true;
  private reject?: (error: Error) => void;

  check() {
    if (!this.active) throw new Error('Connection attempt ended.');
  }

  cancel() {
    this.active = false;
    this.reject?.(new Error('Connection attempt cancelled.'));
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    const deadline = new Promise<never>((_, reject) => {
      this.reject = reject;
    });
    const timer = setTimeout(() => {
      this.active = false;
      const message =
        this.stage === 'permissions'
          ? 'Bluetooth permission check timed out. Allow Nearby devices in app settings and retry.'
          : this.stage === 'restoring'
          ? 'Connected, but loading saved data timed out. Try syncing again.'
          : `${connectionLabels[this.stage].replace(
              '…',
              '',
            )} timed out. Keep the band nearby and disconnect it from other phones or apps, then retry.`;
      this.reject?.(new Error(message));
    }, CONNECTION_DEADLINE_MS);
    try {
      return await Promise.race([
        Promise.resolve().then(() => {
          this.check();
          return work();
        }),
        deadline,
      ]);
    } finally {
      this.active = false;
      clearTimeout(timer);
      this.reject = undefined;
    }
  }
}

export function connectionFailureMessage(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error)
    return String(error.message);
  return typeof error === 'string' ? error : 'Could not connect. Please retry.';
}
