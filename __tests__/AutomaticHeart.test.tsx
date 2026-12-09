import React from 'react';
import { NativeModules } from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import { darkColors } from '../theme';
import type { AutomaticHeartState } from '../heartHistory';

const api = {
  addListener: jest.fn(),
  removeListeners: jest.fn(),
  getFeatures: jest.fn(),
  deviceCommand: jest.fn(),
};
NativeModules.Band = api;
const Features = require('../DeviceFeatures').default;
let screen: Renderer.ReactTestRenderer;
let received: AutomaticHeartState;
let refresh: ((scope?: 'overview' | 'page') => Promise<void>) | undefined;
const registerRefresh = (
  handler?: (scope?: 'overview' | 'page') => Promise<void>,
) => {
  refresh = handler;
};
const capture = (state: AutomaticHeartState) => {
  received = state;
};
const run = async (action: () => Promise<void>) => {
  await action();
};
function Harness({
  connected = true,
  page = 'Home',
}: {
  connected?: boolean;
  page?: 'Home' | 'Health';
}) {
  return (
    <Features
      connected={connected}
      disabled={false}
      colors={darkColors}
      page={page}
      run={run}
      onAutomaticHeartChange={capture}
      onRefreshReady={registerRefresh}
    />
  );
}
async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}
beforeEach(async () => {
  jest.useFakeTimers();
  api.getFeatures.mockReset().mockResolvedValue({ autoMonitoring: true });
  api.deviceCommand.mockReset().mockImplementation(async (action: string) =>
    action === 'readAuto'
      ? [{ funType: 'PULSE_RATE', switchOpen: true, measureInterval: 10 }]
      : [
          {
            date: '2026-12-08',
            clock: '12:00:00',
            values: { heartRate: 72 },
          },
        ],
  );
  await act(async () => {
    screen = Renderer.create(<Harness />);
  });
});
afterEach(async () => {
  await act(async () => screen.unmount());
  jest.useRealTimers();
});
test('reads history on request without polling or writing settings', async () => {
  await advance(60000);
  expect(api.deviceCommand).not.toHaveBeenCalled();
  await act(async () => {
    await refresh?.('overview');
  });
  expect(api.deviceCommand.mock.calls.map(call => call[0])).toEqual([
    'readAuto',
    'heartHistory',
  ]);
  expect(received.monitoring?.measureInterval).toBe(10);
  expect(received.points[0].bpm).toBe(72);
  await advance(30000);
  expect(api.deviceCommand).toHaveBeenCalledTimes(2);
  await advance(270000);
  expect(api.deviceCommand.mock.calls.map(call => call[0])).toEqual([
    'readAuto',
    'heartHistory',
  ]);
});
test('ignores a history response after disconnecting', async () => {
  let complete!: (records: unknown) => void;
  api.deviceCommand.mockImplementation(async (action: string) =>
    action === 'readAuto'
      ? []
      : new Promise(resolve => {
          complete = resolve;
        }),
  );
  await act(async () => {
    refresh?.('overview');
  });
  await act(async () => screen.update(<Harness connected={false} />));
  await act(async () =>
    complete([
      { date: '2026-12-08', clock: '12:00:00', values: { heartRate: 100 } },
    ]),
  );
  expect(received.points).toEqual([]);
  expect(received.syncing).toBe(false);
});

test('opening Health reuses the completed overview transfer', async () => {
  await act(async () => {
    await refresh?.('overview');
  });
  api.deviceCommand.mockClear();
  await act(async () => {
    screen.update(<Harness page="Health" />);
  });
  expect(api.deviceCommand).not.toHaveBeenCalled();
  await act(async () => {
    await refresh?.('page');
  });
  expect(api.deviceCommand.mock.calls.map(call => call[0])).toEqual([
    'readAuto',
    'heartHistory',
    'dailyHistory',
  ]);
});

test('a failed history transfer is retried only by an explicit refresh', async () => {
  api.deviceCommand.mockImplementation(async action => {
    if (action === 'heartHistory')
      throw new Error('History transfer timed out');
    return [];
  });
  await act(async () => {
    await refresh?.('overview');
  });
  expect(received.error).toContain('timed out');
  expect(received.syncing).toBe(false);
  api.deviceCommand.mockClear();
  await act(async () => {
    await refresh?.('overview');
  });
  expect(
    api.deviceCommand.mock.calls.some(call => call[0] === 'heartHistory'),
  ).toBe(false);
  await act(async () => {
    await refresh?.('page');
  });
  expect(
    api.deviceCommand.mock.calls.filter(call => call[0] === 'heartHistory'),
  ).toHaveLength(1);
});
