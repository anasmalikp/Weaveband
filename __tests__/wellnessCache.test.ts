import {
  WellnessScoreSession,
  isWellnessResponse,
  type WellnessScoreStore,
} from '../wellnessCache';
import type { WellnessResponse } from '../wellnessProtocol';

export const result = (score = 72): WellnessResponse => ({
  algorithmVersion: '1',
  day: '2026-12-11',
  interpretation: 'Wellness estimate',
  readiness: {
    score,
    status: 'ready',
    activeComponents: [],
    missingSensors: [],
    missingData: [],
  },
  sleep: { score: 81, status: 'ready' },
  stress: { score: 25, status: 'ready', label: 'Relaxed' },
  skinTemperature: null,
  bloodPressure: null,
  spo2: null,
});
const envelope = (value = result(), owner = 'account-1', device = 'band-1') =>
  JSON.stringify({
    version: 1,
    owner,
    device,
    savedAt: Date.now(),
    result: value,
  });
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { promise, resolve };
};
function setup() {
  const store: jest.Mocked<WellnessScoreStore> = {
    getWellnessScores: jest.fn().mockResolvedValue(envelope()),
    saveWellnessScores: jest.fn().mockResolvedValue(undefined),
  };
  const fetch = jest.fn().mockResolvedValue(result(85));
  const publish = jest.fn(),
    error = jest.fn();
  const session = new WellnessScoreSession({
    owner: 'account-1',
    device: 'band-1',
    store,
    fetch,
    publish,
    error,
  });
  return { store, fetch, publish, error, session };
}

test('restores offline scores before a pending refresh and persists the fresh response', async () => {
  const item = setup(),
    network = deferred<WellnessResponse>();
  item.fetch.mockReturnValue(network.promise);
  const refresh = item.session.refresh();
  await item.session.restore();
  expect(item.publish).toHaveBeenLastCalledWith(result(), true);
  network.resolve(result(85));
  await refresh;
  expect(item.publish).toHaveBeenLastCalledWith(result(85), false);
  expect(item.store.saveWellnessScores).toHaveBeenCalledWith(
    'account-1',
    'band-1',
    JSON.stringify(result(85)),
  );
});

test('a delayed cache read cannot overwrite a fresh response', async () => {
  const item = setup(),
    disk = deferred<string>();
  item.store.getWellnessScores.mockReturnValue(disk.promise);
  const restore = item.session.restore();
  await item.session.refresh();
  disk.resolve(envelope(result(30)));
  await restore;
  expect(item.publish).toHaveBeenCalledTimes(1);
  expect(item.publish).toHaveBeenCalledWith(result(85), false);
});

test.each([
  ['other-account', 'band-1'],
  ['account-1', 'other-band'],
])(
  'refuses cached scores from another identity: %s / %s',
  async (owner, device) => {
    const item = setup();
    item.store.getWellnessScores.mockResolvedValue(
      envelope(result(), owner, device),
    );
    await item.session.restore();
    expect(item.publish).not.toHaveBeenCalled();
  },
);

test('network failure retains cached scores and concurrent refreshes share one request', async () => {
  const item = setup();
  await item.session.restore();
  item.fetch.mockRejectedValue(new Error('Offline'));
  const first = item.session.refresh(),
    second = item.session.refresh();
  expect(first).toBe(second);
  await first;
  expect(item.fetch).toHaveBeenCalledTimes(1);
  expect(item.publish).toHaveBeenCalledTimes(1);
  expect(item.error).toHaveBeenCalledWith('Offline');
});

test('disposed sessions cannot publish late disk or network responses', async () => {
  const item = setup(),
    network = deferred<WellnessResponse>(),
    disk = deferred<string>();
  item.fetch.mockReturnValue(network.promise);
  item.store.getWellnessScores.mockReturnValue(disk.promise);
  const requests = [item.session.restore(), item.session.refresh()];
  item.session.dispose();
  network.resolve(result(99));
  disk.resolve(envelope());
  await Promise.all(requests);
  expect(item.publish).not.toHaveBeenCalled();
  expect(item.store.saveWellnessScores).not.toHaveBeenCalled();
});

test('corrupt or invalid scores are ignored and failed persistence does not hide fresh scores', async () => {
  const item = setup();
  item.store.getWellnessScores.mockResolvedValue('{broken');
  await item.session.restore();
  expect(item.publish).not.toHaveBeenCalled();
  expect(
    isWellnessResponse({
      ...result(),
      readiness: { ...result().readiness, score: NaN },
    }),
  ).toBe(false);
  item.store.saveWellnessScores.mockRejectedValue(new Error('Storage full'));
  await item.session.refresh();
  expect(item.publish).toHaveBeenCalledWith(result(85), false);
  expect(item.error).toHaveBeenCalledWith(
    'Scores updated, but could not be saved for offline use.',
  );
});

test('a fresh unsupported/null result replaces old scores without making up zero', async () => {
  const item = setup(),
    unsupported = {
      ...result(),
      readiness: { ...result().readiness, score: null, status: 'unsupported' },
    };
  await item.session.restore();
  item.fetch.mockResolvedValue(unsupported);
  await item.session.refresh();
  expect(item.publish).toHaveBeenLastCalledWith(unsupported, false);
});
