import { LiveActivityPoller } from '../liveActivity';

const reading = (steps: number) => ({
  steps,
  distance: steps / 1500,
  calories: steps / 25,
});
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

test('reads every 15 seconds while changing and slows to 60 seconds when unchanged', async () => {
  const read = jest.fn().mockResolvedValue(reading(100));
  const publish = jest.fn();
  const poller = new LiveActivityPoller({
    read,
    publish,
    currentSteps: () => 100,
  });
  poller.start();
  await jest.advanceTimersByTimeAsync(14_999);
  expect(read).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  expect(read).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(15_000);
  expect(read).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(59_999);
  expect(read).toHaveBeenCalledTimes(2);
  read.mockResolvedValue(reading(130));
  await jest.advanceTimersByTimeAsync(1);
  expect(publish).toHaveBeenLastCalledWith(reading(130));
  await jest.advanceTimersByTimeAsync(15_000);
  expect(read).toHaveBeenCalledTimes(4);
  poller.stop();
});

test('stopping removes polling and discards an in-flight reading, without overlapping on resume', async () => {
  let resolve!: (value: ReturnType<typeof reading>) => void;
  const read = jest.fn(
    () =>
      new Promise<ReturnType<typeof reading>>(done => {
        resolve = done;
      }),
  );
  const publish = jest.fn();
  const poller = new LiveActivityPoller({
    read,
    publish,
    currentSteps: () => 0,
  });
  poller.start();
  await jest.advanceTimersByTimeAsync(15_000);
  await jest.advanceTimersByTimeAsync(60_000);
  expect(read).toHaveBeenCalledTimes(1);
  poller.stop();
  expect(jest.getTimerCount()).toBe(0);
  poller.start();
  await jest.advanceTimersByTimeAsync(15_000);
  expect(read).toHaveBeenCalledTimes(1);
  resolve(reading(999));
  await Promise.resolve();
  expect(publish).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(15_000);
  expect(read).toHaveBeenCalledTimes(2);
  poller.stop();
});

test('busy reads do not publish stale data, and errors back off to at most one check every five minutes', async () => {
  const read = jest
    .fn()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValue(new Error('Band busy'));
  const publish = jest.fn();
  const poller = new LiveActivityPoller({
    read,
    publish,
    currentSteps: () => undefined,
  });
  poller.start();
  await jest.advanceTimersByTimeAsync(15_000);
  expect(publish).not.toHaveBeenCalled();
  for (const delay of [15_000, 30_000, 60_000, 120_000, 240_000, 300_000]) {
    const before = read.mock.calls.length;
    await jest.advanceTimersByTimeAsync(delay - 1);
    expect(read).toHaveBeenCalledTimes(before);
    await jest.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(before + 1);
  }
  expect(publish).not.toHaveBeenCalled();
  poller.stop();
});

test('malformed readings never replace the displayed count', async () => {
  const read = jest
    .fn()
    .mockResolvedValue({ steps: -1, distance: NaN, calories: 0 });
  const publish = jest.fn();
  const poller = new LiveActivityPoller({
    read,
    publish,
    currentSteps: () => 100,
  });
  poller.start();
  await jest.advanceTimersByTimeAsync(15_000);
  expect(publish).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(29_999);
  expect(read).toHaveBeenCalledTimes(1);
  poller.stop();
});
