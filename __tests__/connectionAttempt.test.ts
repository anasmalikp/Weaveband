import {
  ConnectionAttempt,
  CONNECTION_DEADLINE_MS,
  SAVED_BAND_DEADLINE_MS,
  connectionFailureMessage,
  loadSavedBandData,
  type ConnectionStage,
} from '../connectionAttempt';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('successful connection clears its only timer', async () => {
  const attempt = new ConnectionAttempt();
  await expect(attempt.run(async () => 'connected')).resolves.toBe('connected');
  expect(jest.getTimerCount()).toBe(0);
});

test.each<ConnectionStage>([
  'permissions',
  'releasing',
  'connecting',
  'enabling',
  'authenticating',
  'restoring',
])(
  'a stalled %s stage ends with a useful error and rejects late work',
  async stage => {
    const attempt = new ConnectionAttempt();
    attempt.stage = stage;
    let finish!: () => void;
    const continuation = jest.fn();
    const result = attempt.run(async () => {
      await new Promise<void>(resolve => {
        finish = resolve;
      });
      attempt.check();
      continuation();
    });
    const rejected = result.catch(error => error);
    await Promise.resolve();
    jest.advanceTimersByTime(CONNECTION_DEADLINE_MS);
    expect(await rejected).toEqual(
      expect.objectContaining({ message: expect.stringMatching(/timed out/) }),
    );
    finish();
    await Promise.resolve();
    expect(continuation).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  },
);

test('cancel ends a stalled attempt immediately and a fresh attempt can succeed', async () => {
  const attempt = new ConnectionAttempt();
  const pending = attempt.run(() => new Promise(() => {}));
  const rejected = pending.catch(error => error);
  attempt.cancel();
  expect(await rejected).toEqual(
    expect.objectContaining({ message: expect.stringContaining('cancelled') }),
  );
  expect(jest.getTimerCount()).toBe(0);
  await expect(new ConnectionAttempt().run(async () => true)).resolves.toBe(
    true,
  );
});

test('native rejection objects retain their actionable message', () => {
  expect(
    connectionFailureMessage({
      code: 'AUTH',
      message: 'Band rejected the password.',
    }),
  ).toBe('Band rejected the password.');
  expect(connectionFailureMessage(undefined)).toContain('retry');
});

test('saved-band reads have their own deadline and can be retried', async () => {
  const pending = loadSavedBandData(() => new Promise(() => {}));
  const rejected = pending.catch(error => error);
  jest.advanceTimersByTime(SAVED_BAND_DEADLINE_MS);
  expect(await rejected).toEqual(
    expect.objectContaining({
      message: expect.stringContaining('saved band data timed out'),
    }),
  );
  await expect(loadSavedBandData(async () => 'cache')).resolves.toBe('cache');
  expect(jest.getTimerCount()).toBe(0);
});
