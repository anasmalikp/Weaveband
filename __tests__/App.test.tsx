/* eslint @react-native/no-deep-imports: "off" */
import React from 'react';
import {
  AccessibilityInfo,
  DeviceEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Text,
  TextInput,
  StatusBar,
  RefreshControl,
  ScrollView,
  AppState,
} from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import { darkColors, lightColors } from '../theme';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'light'),
}));
const mockColorScheme =
  require('react-native/Libraries/Utilities/useColorScheme').default;

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaProvider: View, SafeAreaView: View };
});
NativeModules.Band = {
  addListener: jest.fn(),
  removeListeners: jest.fn(),
  getAccountState: jest.fn(async () =>
    JSON.stringify({
      backendUrl: 'http://localhost:4000',
      token: 'test-token',
      user: { id: '1', name: 'Test User', email: 'test@example.com' },
    }),
  ),
  setAccountState: jest.fn(async () => {}),
  getRememberedBand: jest.fn(async () => null),
  getHealthCache: jest.fn(async () => null),
  saveHealthCache: jest.fn(async () => {}),
  reconnectRememberedBand: jest.fn(async () => {}),
  closeConnection: jest.fn(async () => {}),
  scan: jest.fn(async () => {}),
  connect: jest.fn(async () => {}),
  cancelConnectionAttempt: jest.fn(async () => {}),
  disconnect: jest.fn(async () => {}),
  readBattery: jest.fn(async () => ({
    isPercent: true,
    value: 80,
    powerMode: 1,
    low: false,
  })),
  readActivity: jest.fn(async () => ({
    steps: 1234,
    distance: 0.9,
    calories: 42,
  })),
  readSleep: jest.fn(async () => ({ records: [], days: 3, truncated: false })),
  startHeart: jest.fn(async () => {}),
  stopHeart: jest.fn(async () => {}),
  getFeatures: jest.fn(async () => ({ oxygen: true })),
  deviceCommand: jest.fn(async (action: string) =>
    action.endsWith('History') ? [] : undefined,
  ),
  cancelDeviceMeasurement: jest.fn(async () => {}),
};
const App = require('../App').default;
let screen: Renderer.ReactTestRenderer;

test('native connection ownership prevents a second JavaScript reconnect loop', async () => {
  NativeModules.Band.nativeReconnectManaged = true;
  NativeModules.Band.getRememberedBand.mockResolvedValue({
    address: 'AA:BB:CC:DD:EE:FF',
    autoReconnect: true,
    connected: false,
    settings: {},
  });
  try {
    await act(async () => {
      screen.unmount();
      screen = Renderer.create(<App />);
    });
    expect(NativeModules.Band.reconnectRememberedBand).not.toHaveBeenCalled();
    await emit({ type: 'state', state: 'disconnected' });
    expect(NativeModules.Band.reconnectRememberedBand).not.toHaveBeenCalled();
  } finally {
    delete NativeModules.Band.nativeReconnectManaged;
  }
});

test('a background connection event does not start a history sync', async () => {
  const previousState = AppState.currentState;
  AppState.currentState = 'background';
  NativeModules.Band.readActivity.mockClear();
  try {
    await emit({ type: 'state', state: 'connected' });
    expect(NativeModules.Band.readActivity).not.toHaveBeenCalled();
  } finally {
    AppState.currentState = previousState;
  }
});

test('locking and unlocking during sync preserves one transfer and does not restart history reads', async () => {
  const previous = AppState.currentState;
  const callbacks: Array<(state: 'active' | 'background') => void> = [];
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, callback) => {
      callbacks.push(callback);
      return { remove: jest.fn() };
    });
  let nextToken = 0;
  NativeModules.Band.beginBackgroundTransfer = jest.fn(async () => ++nextToken);
  NativeModules.Band.endBackgroundTransfer = jest.fn(async () => {});
  let finish!: (value: object) => void;
  NativeModules.Band.readActivity.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  try {
    await act(async () => {
      screen.unmount();
      screen = Renderer.create(<App />);
    });
    await emit({ type: 'state', state: 'connected' });
    const starts = NativeModules.Band.beginBackgroundTransfer.mock.calls.length;
    const reads = NativeModules.Band.readActivity.mock.calls.length;
    const closes = NativeModules.Band.closeConnection.mock.calls.length;
    expect(starts).toBe(1);
    expect(
      NativeModules.Band.beginBackgroundTransfer.mock.invocationCallOrder[0],
    ).toBeLessThan(NativeModules.Band.readBattery.mock.invocationCallOrder[0]);
    await act(async () => {
      AppState.currentState = 'background';
      callbacks.forEach(callback => callback('background'));
      AppState.currentState = 'active';
      callbacks.forEach(callback => callback('active'));
    });
    expect(NativeModules.Band.beginBackgroundTransfer).toHaveBeenCalledTimes(
      starts,
    );
    expect(NativeModules.Band.readActivity).toHaveBeenCalledTimes(reads);
    expect(NativeModules.Band.closeConnection).toHaveBeenCalledTimes(closes);
    expect(NativeModules.Band.endBackgroundTransfer).not.toHaveBeenCalled();
    await act(async () => {
      finish({ steps: 1234, distance: 1, calories: 42 });
    });
    expect(NativeModules.Band.endBackgroundTransfer).toHaveBeenCalledWith(1);
    expect(bandControlValue()).toContain('Connected');
    await act(async () => {
      AppState.currentState = 'background';
      callbacks.forEach(callback => callback('background'));
      AppState.currentState = 'active';
      callbacks.forEach(callback => callback('active'));
    });
    expect(NativeModules.Band.beginBackgroundTransfer).toHaveBeenCalledTimes(1);
    await emit({ type: 'state', state: 'disconnected' });
    await emit({ type: 'state', state: 'connected' });
    expect(NativeModules.Band.beginBackgroundTransfer).toHaveBeenCalledTimes(1);
    await pull();
    expect(NativeModules.Band.beginBackgroundTransfer).toHaveBeenCalledTimes(2);
  } finally {
    AppState.currentState = previous;
    delete NativeModules.Band.beginBackgroundTransfer;
    delete NativeModules.Band.endBackgroundTransfer;
  }
});

test('an interrupted transfer keeps cached readings and allows sync to resume', async () => {
  let finish!: (value: object) => void;
  NativeModules.Band.readActivity.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  await emit({ type: 'state', state: 'connected' });
  await emit({
    type: 'syncInterrupted',
    message:
      'Sync paused after its background time limit. Saved readings were kept.',
  });
  expect(bandControlValue()).toContain('Sync needs attention');
  const message = await bandPanelText();
  expect(message).toContain('tap Sync now to resume');
  expect(message).not.toContain('Open the app to resume');
  await act(async () => {
    finish({ steps: 9999, distance: 9, calories: 900 });
  });
  expect(text()).not.toContain('9,999');
  await pull();
  expect(bandControlValue()).toContain('Connected');
  expect(text()).toContain('1,234');
});

test('the connection lease is handed to sync without a release gap', async () => {
  let next = 0;
  NativeModules.Band.beginBackgroundTransfer = jest.fn(async () => ++next);
  NativeModules.Band.endBackgroundTransfer = jest.fn(async () => {});
  try {
    await selectNearbyBand();
    await press('Connect to Nearby band');
    const beginOrder =
      NativeModules.Band.beginBackgroundTransfer.mock.invocationCallOrder;
    const ends = NativeModules.Band.endBackgroundTransfer.mock.calls;
    const connectionEnd = ends.findIndex((args: number[]) => args[0] === 1);
    expect(beginOrder).toHaveLength(2);
    expect(beginOrder[1]).toBeLessThan(
      NativeModules.Band.endBackgroundTransfer.mock.invocationCallOrder[
        connectionEnd
      ],
    );
  } finally {
    delete NativeModules.Band.beginBackgroundTransfer;
    delete NativeModules.Band.endBackgroundTransfer;
  }
});

test('restores cached backend scores before the network responds and then saves the fresh scores', async () => {
  const cloud = require('../cloudSync');
  const device = 'AA:BB:CC:DD:EE:FF';
  const owner = cloud.wellnessStorageOwner('http://localhost:4000', '1');
  const cached = {
    algorithmVersion: '1',
    day: '2026-12-11',
    interpretation: 'Wellness estimate',
    readiness: {
      score: 72,
      status: 'ready',
      activeComponents: [],
      missingData: [],
      missingSensors: [],
    },
    sleep: { score: 81, status: 'ready' },
    stress: { score: 25, status: 'ready' },
    skinTemperature: null,
    spo2: null,
    bloodPressure: null,
  };
  let resolve!: (value: unknown) => void;
  jest.spyOn(cloud, 'fetchWellness').mockImplementation(
    () =>
      new Promise(done => {
        resolve = done;
      }),
  );
  NativeModules.Band.getWellnessScores = jest.fn(async () =>
    JSON.stringify({
      version: 1,
      owner,
      device,
      savedAt: Date.now(),
      result: cached,
    }),
  );
  NativeModules.Band.saveWellnessScores = jest.fn(async () => {});
  NativeModules.Band.getRememberedBand.mockResolvedValue({
    address: device,
    autoReconnect: false,
    connected: false,
    settings: {},
  });
  try {
    await act(async () => {
      screen.unmount();
      screen = Renderer.create(<App />);
    });
    const scores = () =>
      screen.root.findByType(require('../WellnessCard').default);
    expect(scores().props.result.readiness.score).toBe(72);
    expect(scores().props.cached).toBe(true);
    const updated = {
      ...cached,
      readiness: { ...cached.readiness, score: 85 },
    };
    await act(async () => resolve(updated));
    expect(scores().props.result.readiness.score).toBe(85);
    expect(scores().props.cached).toBe(false);
    expect(NativeModules.Band.saveWellnessScores).toHaveBeenCalledWith(
      owner,
      device,
      JSON.stringify(updated),
    );
  } finally {
    delete NativeModules.Band.getWellnessScores;
    delete NativeModules.Band.saveWellnessScores;
  }
});

test('shows only the name configured in Settings and preserves its capitalization', async () => {
  NativeModules.Band.getRememberedBand.mockResolvedValue({
    address: 'AA:BB:CC:DD:EE:FF',
    name: 'Factory name',
    connected: false,
    autoReconnect: false,
    settings: { bandName: 'vanta' },
  });
  await act(async () => {
    screen.unmount();
    screen = Renderer.create(<App />);
  });
  expect(bandControlValue()).toContain('vanta');
  expect(text()).not.toContain('Vanta');
  expect(text()).not.toContain('Factory name');
  await press('Open settings');
  expect(
    screen.root.findAllByProps({ accessibilityLabel: 'Band name: vanta' })
      .length,
  ).toBeGreaterThan(0);
  await act(async () =>
    screen.root
      .findByType(require('../DeviceFeatures').default)
      .props.onBandNameSaved('Morning band'),
  );
  expect(
    screen.root.findAllByProps({
      accessibilityLabel: 'Band name: Morning band',
    }).length,
  ).toBeGreaterThan(0);
  await press('Back');
  expect(bandControlValue()).toContain('Morning band');
  expect(text()).not.toContain('Factory name');
});

test('live steps refresh the visible count without history reads, storage writes, or cloud uploads and stop in background', async () => {
  const previousState = AppState.currentState;
  const listeners = new Set<(state: 'active' | 'background') => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) };
  });
  const cloud = jest
    .spyOn(require('../cloudSync'), 'syncBandData')
    .mockResolvedValue({});
  AppState.currentState = 'active';
  jest.useFakeTimers();
  try {
    await act(async () => {
      screen.unmount();
      screen = Renderer.create(<App />);
    });
    await emit({ type: 'state', state: 'connected' });
    await pull();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1500);
    });
    cloud.mockClear();
    NativeModules.Band.readActivity
      .mockClear()
      .mockResolvedValueOnce({ steps: 7777, distance: 5, calories: 250 });
    NativeModules.Band.readBattery.mockClear();
    NativeModules.Band.deviceCommand.mockClear();
    NativeModules.Band.saveHealthCache.mockClear();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(13_500);
    });
    expect(NativeModules.Band.readActivity).toHaveBeenCalledTimes(1);
    expect(text()).toContain('7,777');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1500);
    });
    expect(NativeModules.Band.readBattery).not.toHaveBeenCalled();
    expect(NativeModules.Band.deviceCommand).not.toHaveBeenCalled();
    expect(NativeModules.Band.saveHealthCache).not.toHaveBeenCalled();
    expect(cloud).not.toHaveBeenCalled();
    await act(async () => {
      AppState.currentState = 'background';
      listeners.forEach(listener => listener('background'));
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(300_000);
    });
    expect(NativeModules.Band.readActivity).toHaveBeenCalledTimes(1);
  } finally {
    AppState.currentState = previousState;
    await act(async () => screen.unmount());
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});

test('home omits menstrual cycle navigation for a male profile', async () => {
  let male = true;
  NativeModules.Band.getRememberedBand.mockImplementation(async () => ({
    address: 'AA:BB:CC:DD:EE:FF',
    connected: false,
    autoReconnect: false,
    settings: { profile: { male } },
  }));
  await act(async () => {
    screen.unmount();
    screen = Renderer.create(<App />);
  });
  const cycleLinks = () =>
    screen.root.findAll(
      node =>
        node.props.accessibilityLabel === 'Open cycle' &&
        typeof node.props.onPress === 'function',
    );
  expect(cycleLinks()).toHaveLength(0);
  male = false;
  await act(async () => {
    screen.unmount();
    screen = Renderer.create(<App />);
  });
  expect(cycleLinks().length).toBeGreaterThan(0);
});

test('history sync releases its bounded native connection hold after a failed read', async () => {
  NativeModules.Band.beginBackgroundTransfer = jest.fn(async () => 42);
  NativeModules.Band.endBackgroundTransfer = jest.fn(async () => {});
  NativeModules.Band.readActivity.mockRejectedValueOnce(
    new Error('Read failed'),
  );
  try {
    await emit({ type: 'state', state: 'connected' });
    await pull();
    expect(NativeModules.Band.beginBackgroundTransfer).toHaveBeenCalled();
    expect(NativeModules.Band.endBackgroundTransfer).toHaveBeenCalledWith(42);
  } finally {
    delete NativeModules.Band.beginBackgroundTransfer;
    delete NativeModules.Band.endBackgroundTransfer;
  }
});
async function emit(event: object) {
  if (
    (event as { state?: string }).state === 'connected' &&
    !(await NativeModules.Band.getRememberedBand())
  ) {
    NativeModules.Band.getRememberedBand.mockResolvedValue({
      address: 'AA:BB:CC:DD:EE:FF',
      autoReconnect: false,
      connected: true,
      settings: {},
    });
  }
  await act(async () => {
    DeviceEventEmitter.emit('BandEvent', event);
  });
}
function text() {
  return screen.root
    .findAllByType(Text)
    .map(node => node.props.children)
    .flat()
    .join(' ');
}
function bandControlValue() {
  return String(
    screen.root.findAll(n => n.props.accessibilityLabel === 'Band status')[0]
      ?.props.accessibilityValue?.text ?? '',
  );
}
async function bandPanelText() {
  await press('Band status');
  const value = text();
  await press('Close band panel');
  return value;
}
async function pull() {
  await act(async () => {
    await screen.root.findByType(RefreshControl).props.onRefresh();
  });
}
async function press(label: string) {
  const findButton = () =>
    screen.root
      .findAll(
        node =>
          node.props.accessibilityRole === 'button' &&
          typeof node.props.onPress === 'function',
      )
      .find(
        node =>
          node.props.accessibilityLabel === label ||
          node.findAllByType(Text).some(t => t.props.children === label),
      );
  let button = findButton();
  if (
    !button &&
    [
      'Manage band',
      'Manage saved band',
      'Connect your band',
      'Sign in to connect',
    ].includes(label)
  ) {
    await press('Band status');
    button = findButton();
  }
  if (!button) {
    throw new Error(`Missing button: ${label}`);
  }
  await act(async () => {
    await button.props.onPress();
  });
}
beforeEach(async () => {
  // Layout and navigation tests do not need the native animation driver.
  jest
    .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
    .mockResolvedValue(true);
  jest.clearAllMocks();
  NativeModules.Band.getRememberedBand.mockReset().mockResolvedValue(null);
  NativeModules.Band.getHealthCache.mockReset().mockResolvedValue(null);
  NativeModules.Band.saveHealthCache.mockReset().mockResolvedValue(undefined);
  NativeModules.Band.connect.mockImplementation(async () => {
    NativeModules.Band.getRememberedBand.mockResolvedValue({
      address: 'AA:BB:CC:DD:EE:FF',
      autoReconnect: false,
      connected: true,
      settings: {},
    });
    DeviceEventEmitter.emit('BandEvent', { type: 'state', state: 'connected' });
  });
  NativeModules.Band.reconnectRememberedBand
    .mockReset()
    .mockResolvedValue(undefined);
  mockColorScheme.mockReturnValue('light');
  jest
    .spyOn(PermissionsAndroid, 'requestMultiple')
    .mockImplementation(
      async permissions =>
        Object.fromEntries(permissions.map(p => [p, 'granted'])) as Awaited<
          ReturnType<typeof PermissionsAndroid.requestMultiple>
        >,
    );
  await act(async () => {
    screen = Renderer.create(<App />);
  });
});
test('follows system theme changes and updates the status bar', async () => {
  const background = () =>
    screen.root.findAll(node => node.props.testID === 'dashboard')[0].props
      .style.backgroundColor;
  expect(background()).toBe(lightColors.background);
  expect(screen.root.findByType(StatusBar).props.barStyle).toBe('dark-content');
  mockColorScheme.mockReturnValue('dark');
  await act(async () => {
    screen.update(<App />);
  });
  expect(background()).toBe(darkColors.background);
  expect(screen.root.findByType(StatusBar).props.barStyle).toBe(
    'light-content',
  );
  mockColorScheme.mockReturnValue('light');
  await act(async () => {
    screen.update(<App />);
  });
  expect(background()).toBe(lightColors.background);
});

test('relaunch restores the saved profile and reconnects without replaying settings', async () => {
  await act(async () => screen.unmount());
  let online = false;
  const settings = {
    profile: {
      height: 175,
      weight: 72,
      age: 30,
      male: true,
      steps: 9000,
      sleep: 450,
    },
  };
  NativeModules.Band.getRememberedBand.mockImplementation(async () => ({
    address: 'AA:BB:CC:DD:EE:FF',
    autoReconnect: true,
    connected: online,
    settings,
  }));
  NativeModules.Band.reconnectRememberedBand.mockImplementation(async () => {
    online = true;
    DeviceEventEmitter.emit('BandEvent', { type: 'state', state: 'connected' });
  });
  await act(async () => {
    screen = Renderer.create(<App />);
  });
  expect(NativeModules.Band.reconnectRememberedBand).toHaveBeenCalledTimes(1);
  expect(NativeModules.Band.scan).not.toHaveBeenCalled();
  expect(
    NativeModules.Band.deviceCommand.mock.calls.some((call: unknown[]) =>
      /^profile|^set/.test(String(call[0])),
    ),
  ).toBe(false);
  await press('Open settings');
  await press('User details');
  expect(text()).toContain('175 cm');
  expect(text()).toContain('72 kg');
  expect(text()).toContain('07:30');
  expect(
    screen.root
      .findAllByType(TextInput)
      .find(input => input.props.accessibilityLabel === 'Daily step goal')
      ?.props.value,
  ).toBe('9000');
});

test('explicitly disconnected bands retain settings without reconnecting on launch', async () => {
  await act(async () => screen.unmount());
  NativeModules.Band.getRememberedBand.mockResolvedValue({
    address: 'AA:BB:CC:DD:EE:FF',
    autoReconnect: false,
    connected: false,
    settings: {
      profile: {
        height: 168,
        weight: 65,
        age: 28,
        male: false,
        steps: 8000,
        sleep: 480,
      },
    },
  });
  await act(async () => {
    screen = Renderer.create(<App />);
  });
  expect(NativeModules.Band.reconnectRememberedBand).not.toHaveBeenCalled();
  await press('Open settings');
  expect(text()).not.toContain('168 cm');
  await press('User details');
  expect(text()).toContain('168 cm');
  expect(text()).toContain('08:00');
  await press('Back');
  await press('Back');
  await press('Manage saved band');
  expect(text()).toContain('Reconnect saved band');
});

test('manage band shows authenticated firmware without exposing raw diagnostics', async () => {
  await emit({ type: 'info', firmware: '00.91.01', deviceTestVersion: '5973' });
  await emit({ type: 'state', state: 'connected' });
  await press('Manage band');
  expect(text()).toContain('00.91.01 (5973)');
  expect(text()).toContain('Android pairing is separate');
  expect(text()).not.toContain('Raw Sensor Diagnostics');
});

test('failed reconnect keeps saved settings and does not loop', async () => {
  await act(async () => screen.unmount());
  NativeModules.Band.getRememberedBand.mockResolvedValue({
    address: 'AA:BB:CC:DD:EE:FF',
    autoReconnect: true,
    connected: false,
    settings: {
      profile: {
        height: 180,
        weight: 75,
        age: 32,
        male: true,
        steps: 10000,
        sleep: 480,
      },
    },
  });
  NativeModules.Band.reconnectRememberedBand.mockRejectedValue(
    new Error('Turn on Bluetooth, then try again.'),
  );
  await act(async () => {
    screen = Renderer.create(<App />);
  });
  expect(text()).toContain('Turn on Bluetooth, then try again.');
  expect(NativeModules.Band.reconnectRememberedBand).toHaveBeenCalledTimes(1);
  await press('Open settings');
  await press('User details');
  expect(text()).toContain('180 cm');
  expect(text()).toContain('75 kg');
});
test('syncs multiple sleep sessions and keeps them visible on disconnect', async () => {
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  NativeModules.Band.readSleep.mockResolvedValueOnce({
    days: 3,
    truncated: false,
    records: [
      {
        id: 'night',
        date: today,
        dayOffset: 0,
        start: '23:10',
        end: '06:40',
        totalMinutes: 450,
        deepMinutes: 120,
        lightMinutes: 300,
        wakeCount: 2,
        quality: 4,
      },
      {
        id: 'nap',
        date: today,
        dayOffset: 0,
        start: '14:00',
        end: '14:30',
        totalMinutes: 30,
        deepMinutes: 0,
        lightMinutes: 30,
        wakeCount: 0,
        quality: 0,
      },
    ],
  });
  await emit({ type: 'state', state: 'connected' });
  await press('Open health');
  await pull();
  expect(text()).toContain('7h 30m');
  await press('View sleep details');
  expect(text()).toContain('30m');
  expect(text()).toContain('23:10');
  expect(text()).toContain('Band quality 4/5');
  expect(NativeModules.Band.readSleep).toHaveBeenCalledTimes(2);
  await emit({ type: 'state', state: 'disconnected' });
  expect(text()).toContain('23:10');
  expect(bandControlValue()).toMatch(/not connected/i);
});
test('distinguishes empty sleep history from a failed sync', async () => {
  await emit({ type: 'state', state: 'connected' });
  await press('Open health');
  await pull();
  expect(text()).toContain('No sleep records found');
  NativeModules.Band.readSleep.mockRejectedValueOnce(
    new Error('Sleep sync timed out'),
  );
  await pull();
  expect(await bandPanelText()).toContain('Sleep sync timed out');
});
afterEach(async () => {
  await act(async () => screen.unmount());
  jest.restoreAllMocks();
});

test('app-open restores persisted readings before connecting, even when offline', async () => {
  await act(async () => screen.unmount());
  NativeModules.Band.getRememberedBand.mockResolvedValue({
    address: 'AA:BB:CC:DD:EE:FF',
    connected: false,
    autoReconnect: false,
    settings: {},
  });
  NativeModules.Band.getHealthCache.mockResolvedValue({
    version: 1,
    address: 'AA:BB:CC:DD:EE:FF',
    datasets: {},
    checkpoints: {},
    activity: { steps: 6789, distance: 3, calories: 150 },
    activityAt: Date.now(),
    lastSuccessAt: Date.now() - 10000,
  });
  NativeModules.Band.readActivity.mockClear();
  await act(async () => {
    screen = Renderer.create(<App />);
  });
  expect(text()).toContain('6,789');
  expect(await bandPanelText()).toContain('Last sync');
  expect(NativeModules.Band.readActivity).not.toHaveBeenCalled();
});

test('returning to foreground reuses a recent completed sync and failed pull ends its indicator', async () => {
  await act(async () => screen.unmount());
  const listeners = new Set<(state: 'active' | 'background') => void>();
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((event, listener) => {
      if (event === 'change') listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    });
  NativeModules.Band.getRememberedBand.mockResolvedValue({
    address: 'AA:BB:CC:DD:EE:FF',
    connected: true,
    autoReconnect: true,
    settings: {},
  });
  await act(async () => {
    screen = Renderer.create(<App />);
  });
  const initialCalls = NativeModules.Band.readActivity.mock.calls.length;
  await act(async () => {
    listeners.forEach(listener => listener('background'));
    listeners.forEach(listener => listener('active'));
  });
  expect(NativeModules.Band.readActivity).toHaveBeenCalledTimes(initialCalls);
  NativeModules.Band.readActivity.mockRejectedValueOnce(
    new Error('Bluetooth is disabled'),
  );
  await pull();
  expect(screen.root.findByType(RefreshControl).props.refreshing).toBe(false);
  expect(await bandPanelText()).toContain('Bluetooth is disabled');
  expect(text()).toContain('1,234');
});
test('shows no fabricated measurements and blocks measurement until connected', async () => {
  expect(text()).toContain('Build your daily picture');
  await press('Open health');
  expect(text()).toContain('Connect your band to take a reading.');
  const measure = screen.root
    .findAll(
      node =>
        node.props.accessibilityRole === 'button' &&
        typeof node.props.onPress === 'function',
    )
    .find(node =>
      node
        .findAllByType(Text)
        .some(t => t.props.children === 'Measure heart rate'),
    );
  expect(measure?.props.disabled).toBe(true);
  expect(NativeModules.Band.readBattery).not.toHaveBeenCalled();
});
test('home shows goal rings and offers no sample data', async () => {
  await emit({ type: 'state', state: 'connected' });
  expect(text()).toContain('Daily goals');
  expect(text()).not.toContain('Load demo data');
  expect(text()).not.toContain('Sample');
  expect(text()).not.toContain('82%');
  expect(text().indexOf('Daily goals')).toBeLessThan(text().indexOf('STEPS'));
  expect(text().indexOf('ENERGY')).toBeLessThan(
    text().indexOf('Health & rest'),
  );
});

test('pull-to-refresh updates quietly without disabling measurement controls', async () => {
  await emit({ type: 'state', state: 'connected' });
  await press('Open health');
  let complete!: (value: object) => void;
  NativeModules.Band.readBattery.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        complete = resolve;
      }),
  );
  let pending!: Promise<void>;
  await act(async () => {
    pending = screen.root.findByType(RefreshControl).props.onRefresh();
  });
  expect(screen.root.findByType(RefreshControl).props.refreshing).toBe(true);
  const measure = screen.root
    .findAll(
      node =>
        node.props.accessibilityRole === 'button' &&
        typeof node.props.onPress === 'function',
    )
    .find(node =>
      node
        .findAllByType(Text)
        .some(child => child.props.children === 'Measure heart rate'),
    )!;
  expect(measure.props.disabled).toBe(false);
  await act(async () => {
    complete({ isPercent: true, value: 75, powerMode: 0, low: false });
    await pending;
  });
  expect(screen.root.findByType(RefreshControl).props.refreshing).toBe(false);
  await press('Back');
  expect(text()).toContain('75%');
  expect(bandControlValue()).toContain('75%');
});

test('a disconnected sync cannot block new measurements or replay queued ones', async () => {
  await emit({ type: 'state', state: 'connected' });
  await press('Open health');
  let complete!: (value: object) => void;
  NativeModules.Band.readBattery.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        complete = resolve;
      }),
  );
  let pending!: Promise<void>;
  await act(async () => {
    pending = screen.root.findByType(RefreshControl).props.onRefresh();
  });
  const heart = screen.root.findAll(
    node =>
      node.props.accessibilityRole === 'button' &&
      typeof node.props.onPress === 'function' &&
      node
        .findAllByType(Text)
        .some(t => t.props.children === 'Measure heart rate'),
  )[0];
  await act(async () => {
    heart.props.onPress();
  });
  expect(bandControlValue()).toContain('Syncing');
  expect(NativeModules.Band.startHeart).not.toHaveBeenCalled();
  await emit({ type: 'state', state: 'disconnected' });
  expect(screen.root.findByType(RefreshControl).props.refreshing).toBe(false);
  await emit({ type: 'state', state: 'connected' });
  await press('Measure heart rate');
  expect(NativeModules.Band.startHeart).toHaveBeenCalledTimes(1);
  await act(async () => {
    complete({ isPercent: true, value: 5 });
    await pending;
  });
  expect(NativeModules.Band.startHeart).toHaveBeenCalledTimes(1);
  expect(text()).not.toContain('Working with your band');
});

test('reconnects the remembered band after an unexpected disconnect', async () => {
  await act(async () => screen.unmount());
  NativeModules.Band.getRememberedBand.mockResolvedValue({
    address: 'AA:BB:CC:DD:EE:FF',
    connected: true,
    autoReconnect: true,
    settings: {},
  });
  NativeModules.Band.reconnectRememberedBand.mockImplementation(async () => {
    DeviceEventEmitter.emit('BandEvent', { type: 'state', state: 'connected' });
  });
  await act(async () => {
    screen = Renderer.create(<App />);
  });
  jest.useFakeTimers();
  try {
    await emit({ type: 'state', state: 'disconnected' });
    expect(NativeModules.Band.reconnectRememberedBand).not.toHaveBeenCalled();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2000);
    });
    expect(NativeModules.Band.reconnectRememberedBand).toHaveBeenCalledTimes(1);
    expect(bandControlValue()).toContain('Connected');
  } finally {
    jest.useRealTimers();
  }
});

test('shows the local success animation only after the band connects', async () => {
  await press('Connect your band');
  expect(text()).not.toContain('Connected successfully');
  await emit({ type: 'state', state: 'connecting' });
  expect(text()).not.toContain('Connected successfully');
  await emit({ type: 'state', state: 'connected' });
  expect(text()).toContain('Connected successfully');
  expect(text()).not.toMatch(/sketchfab|3D preview/i);
  await emit({ type: 'state', state: 'disconnected' });
  expect(text()).not.toContain('Connected successfully');
});

test('power-off recovery allows selecting another band without disconnecting or unpairing', async () => {
  await press('Connect your band');
  await emit({ type: 'state', state: 'connected' });
  await emit({ type: 'state', state: 'disconnected' });
  await press('Search for a band');
  await emit({
    type: 'device',
    address: '11:22:33:44:55:66',
    name: "anas's vanta",
    rssi: -50,
  });
  expect(text()).toContain("anas's vanta");
  await press("Connect to anas's vanta");
  expect(NativeModules.Band.connect).toHaveBeenCalledWith(
    '11:22:33:44:55:66',
    '0000',
  );
  expect(NativeModules.Band.disconnect).not.toHaveBeenCalled();
});

test('saved scan nickname takes precedence over a generic advertised name', async () => {
  NativeModules.Band.getRememberedBand.mockResolvedValue({
    address: 'AA:BB:CC:DD:EE:FF',
    autoReconnect: false,
    connected: false,
    settings: { bandName: "anas's vanta" },
  });
  await act(async () => {
    screen.unmount();
    screen = Renderer.create(<App />);
  });
  await press('Manage saved band');
  await press('Search for a band');
  await emit({
    type: 'device',
    address: 'AA:BB:CC:DD:EE:FF',
    name: 'Band',
    rssi: -50,
  });
  expect(
    screen.root.findAllByProps({
      accessibilityLabel: "Connect to anas's vanta",
    }).length,
  ).toBeGreaterThan(0);
});

test('switching bands ignores old connection and activity events and refreshes only the selected band', async () => {
  const previous = 'AA:BB:CC:DD:EE:FF';
  const next = '11:22:33:44:55:66';
  NativeModules.Band.getRememberedBand.mockResolvedValue({
    address: previous,
    autoReconnect: true,
    connected: true,
    settings: {},
  });
  await emit({ type: 'state', state: 'connected', address: previous });
  await press('Manage band');
  await press('Disconnect');
  await emit({ type: 'state', state: 'disconnected', address: previous });
  await press('Search for a band');
  await emit({
    type: 'device',
    address: next,
    name: 'Evening band',
    rssi: -40,
  });
  NativeModules.Band.connect.mockImplementationOnce(async () => {
    DeviceEventEmitter.emit('BandEvent', {
      type: 'state',
      state: 'connected',
      address: previous,
    });
    NativeModules.Band.getRememberedBand.mockResolvedValue({
      address: next,
      connected: true,
      autoReconnect: true,
      settings: { bandName: 'Evening band' },
    });
    DeviceEventEmitter.emit('BandEvent', {
      type: 'state',
      state: 'connected',
      address: next,
    });
  });
  await press('Connect to Evening band');
  await press('Back');
  await emit({ type: 'state', state: 'disconnected', address: previous });
  await emit({
    type: 'bandStatus',
    connected: true,
    address: previous,
    activityLabel: 'Old band report',
  });
  expect(bandControlValue()).toContain('Evening band');
  expect(bandControlValue()).toContain('Connected');
  expect(text()).not.toContain('Old band report');
  NativeModules.Band.saveHealthCache.mockClear();
  await pull();
  expect(bandControlValue()).toContain('Connected');
  expect(NativeModules.Band.saveHealthCache).toHaveBeenCalled();
  expect(
    NativeModules.Band.saveHealthCache.mock.calls.every(
      (args: string[]) => args[0] === next,
    ),
  ).toBe(true);
});

test('scans, verifies a selected band, and reads battery before activity', async () => {
  await press('Connect your band');
  expect(screen.root.findAllByType(TextInput)).toHaveLength(0);
  await press('Search for a band');
  expect(NativeModules.Band.scan).toHaveBeenCalledTimes(1);
  await emit({
    type: 'device',
    name: 'Test Band',
    address: 'AA:BB:CC:DD:EE:FF',
    rssi: -55,
  });
  await press('Connect ↗');
  expect(NativeModules.Band.connect).toHaveBeenCalledWith(
    'AA:BB:CC:DD:EE:FF',
    '0000',
  );
  expect(
    NativeModules.Band.readBattery.mock.invocationCallOrder[0],
  ).toBeLessThan(NativeModules.Band.readActivity.mock.invocationCallOrder[0]);
  await emit({ type: 'state', state: 'connected' });
  await press('Back');
  expect(text()).toContain('80%');
  expect(await bandPanelText()).toContain('Charging');
});

async function selectNearbyBand() {
  await press('Connect your band');
  await press('Search for a band');
  await emit({
    type: 'device',
    name: 'Nearby band',
    address: 'AA:BB:CC:DD:EE:FF',
    rssi: -50,
  });
}

async function sharedNative() {
  const native = NativeModules.Band;
  const previous: Record<string, unknown> = {};
  const install = (key: string, value: unknown) => {
    previous[key] = native[key];
    native[key] = value;
  };
  const at = new Date(Date.now() - 60000).toISOString();
  let captured: string | null = null;
  let queued: { id: number; payload: unknown } | null = null;
  install(
    'getFeatures',
    jest.fn(async () => ({
      historyDays: 3,
      singleDayHistory: true,
      originProtocolVersion: 5,
      workouts: true,
    })),
  );
  install(
    'deviceCommand',
    jest.fn(async (action: string) => {
      if (action === 'dailyHistory')
        throw new Error('Duplicate daily history read');
      return action === 'sharedOriginHistory'
        ? {
            daily: [
              {
                kind: 'daily',
                date: at.slice(0, 10),
                clock: '09:00',
                values: { heartRate: 72, systolic: 118 },
              },
            ],
            originBlocks: [{ timestamp: at, heartRateBpm: 72 }],
            days: 3,
          }
        : [];
    }),
  );
  install(
    'readSharedSleepHistory',
    jest.fn(async () => ({
      sleep: { records: [], days: 3, truncated: false },
      sleepSessions: [],
    })),
  );
  install(
    'authenticateAndGetCapabilities',
    jest.fn(async () => ({
      deviceId: 'AA:BB:CC:DD:EE:FF',
      originProtocolVersion: 5,
      workouts: true,
    })),
  );
  install(
    'syncRawOriginData',
    jest.fn(async () => {
      throw new Error('Duplicate origin read');
    }),
  );
  install(
    'syncRawSleepData',
    jest.fn(async () => {
      throw new Error('Duplicate sleep read');
    }),
  );
  install(
    'readSportGpsData',
    jest.fn(async () => []),
  );
  install(
    'enqueueRawUpload',
    jest.fn(async (_owner: string, json: string) => {
      const payload = JSON.parse(json);
      captured = payload.syncTimestamp;
      queued = { id: 1, payload };
      return 1;
    }),
  );
  install(
    'getCapturedRawAt',
    jest.fn(async () => captured),
  );
  install(
    'peekRawUpload',
    jest.fn(async () => (queued ? JSON.stringify(queued) : null)),
  );
  install(
    'pendingRawUploads',
    jest.fn(async () => (queued ? 1 : 0)),
  );
  install(
    'acknowledgeRawUpload',
    jest.fn(async () => {
      queued = null;
    }),
  );
  install(
    'beginBackgroundTransfer',
    jest.fn(async () => 42),
  );
  install(
    'endBackgroundTransfer',
    jest.fn(async () => {}),
  );
  await act(async () => {
    screen.unmount();
    screen = Renderer.create(<App />);
  });
  return {
    native,
    queued: () => queued,
    cleanup: () => {
      for (const key of Object.keys(previous)) {
        if (previous[key] === undefined) delete native[key];
        else native[key] = previous[key];
      }
    },
  };
}

test('band syncing completes and releases BLE protection while a saved upload is still pending', async () => {
  const cloud = require('../cloudSync');
  let finish!: () => void;
  const send = jest.spyOn(cloud, 'syncRawBiometrics').mockImplementation(
    () =>
      new Promise<void>(resolve => {
        finish = resolve;
      }),
  );
  const fixture = await sharedNative();
  try {
    await selectNearbyBand();
    await press('Connect to Nearby band');
    expect(send).toHaveBeenCalledTimes(1);
    expect(fixture.queued()).not.toBeNull();
    expect(fixture.native.readSharedSleepHistory).toHaveBeenCalledTimes(1);
    expect(fixture.native.syncRawOriginData).not.toHaveBeenCalled();
    expect(fixture.native.syncRawSleepData).not.toHaveBeenCalled();
    expect(fixture.native.readSleep).not.toHaveBeenCalled();
    expect(
      fixture.native.deviceCommand.mock.calls.filter(
        (args: string[]) => args[0] === 'sharedOriginHistory',
      ),
    ).toHaveLength(1);
    expect(fixture.native.readSportGpsData).toHaveBeenCalledTimes(1);
    expect(fixture.native.endBackgroundTransfer).toHaveBeenCalledWith(42);
    const panel = await bandPanelText();
    expect(panel).toContain('Complete');
    expect(panel).toContain('Uploading saved history');
    expect(
      screen.root.findAllByProps({ testID: 'band-sync-spinner' }),
    ).toHaveLength(0);
    await act(async () => {
      finish();
    });
    expect(fixture.queued()).toBeNull();
  } finally {
    fixture.cleanup();
  }
});

test('Retry upload sends the saved snapshot without fetching band history again', async () => {
  const cloud = require('../cloudSync');
  const send = jest
    .spyOn(cloud, 'syncRawBiometrics')
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValue({});
  const fixture = await sharedNative();
  try {
    await selectNearbyBand();
    await press('Connect to Nearby band');
    expect(fixture.queued()).not.toBeNull();
    await emit({ type: 'state', state: 'disconnected' });
    const reads = fixture.native.deviceCommand.mock.calls.length;
    await press('Band status');
    await press('Retry upload');
    expect(send).toHaveBeenCalledTimes(2);
    expect(fixture.queued()).toBeNull();
    expect(fixture.native.deviceCommand).toHaveBeenCalledTimes(reads);
    expect(fixture.native.readSharedSleepHistory).toHaveBeenCalledTimes(1);
    expect(fixture.native.syncRawOriginData).not.toHaveBeenCalled();
    expect(fixture.native.syncRawSleepData).not.toHaveBeenCalled();
  } finally {
    fixture.cleanup();
  }
});

function startNearbyConnection() {
  const button = screen.root.findAll(
    n =>
      n.props.accessibilityRole === 'button' &&
      n.props.accessibilityLabel === 'Connect to Nearby band',
  )[0];
  return button.props.onPress() as Promise<void>;
}

test('failed verification shows the real failure and lets the same band retry without unpairing', async () => {
  await selectNearbyBand();
  NativeModules.Band.connect.mockRejectedValueOnce({
    code: 'NOTIFY',
    message: 'Could not enable band notifications.',
  });
  await press('Connect to Nearby band');
  expect(text()).toContain('Connection failed');
  expect(text()).toContain('Could not enable band notifications.');
  expect(text()).not.toContain('Switching bands');
  expect(text()).toContain('Retry connection');
  expect(NativeModules.Band.cancelConnectionAttempt).toHaveBeenCalledWith(
    'AA:BB:CC:DD:EE:FF',
  );
  await press('Retry connection');
  expect(bandControlValue()).toContain('Connected');
  expect(NativeModules.Band.connect).toHaveBeenCalledTimes(2);
  expect(NativeModules.Band.disconnect).not.toHaveBeenCalled();
});

test('a missing native callback times out, ignores late connection events and permits a clean retry', async () => {
  await selectNearbyBand();
  jest.useFakeTimers();
  let finish!: () => void;
  let pending!: Promise<void>;
  NativeModules.Band.connect.mockImplementationOnce(
    () =>
      new Promise<void>(resolve => {
        finish = resolve;
      }),
  );
  try {
    await act(async () => {
      pending = startNearbyConnection();
    });
    expect(text()).toContain('Connecting to band…');
    await emit({
      type: 'state',
      state: 'releasing',
      address: 'AA:BB:CC:DD:EE:FF',
    });
    expect(text()).toContain('Closing previous connection…');
    await emit({
      type: 'state',
      state: 'enabling',
      address: 'AA:BB:CC:DD:EE:FF',
    });
    expect(text()).toContain('Enabling Bluetooth updates…');
    await emit({
      type: 'state',
      state: 'authenticating',
      address: 'AA:BB:CC:DD:EE:FF',
    });
    expect(text()).toContain('Verifying band…');
    expect(NativeModules.Band.readBattery).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(45_000);
      await pending;
    });
    expect(text()).toContain('Verifying band timed out');
    expect(text()).toContain('Retry connection');
    expect(bandControlValue()).toContain('Connection failed');
    await emit({
      type: 'state',
      state: 'connected',
      address: 'AA:BB:CC:DD:EE:FF',
    });
    await act(async () => {
      finish();
    });
    expect(bandControlValue()).toContain('Connection failed');
    expect(NativeModules.Band.readBattery).not.toHaveBeenCalled();
    await press('Retry connection');
    expect(bandControlValue()).toContain('Connected');
    expect(NativeModules.Band.readBattery).toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

test('permission denial ends selection before native connect and retry requests permission again', async () => {
  await selectNearbyBand();
  (PermissionsAndroid.requestMultiple as jest.Mock).mockResolvedValueOnce({
    'android.permission.BLUETOOTH_CONNECT': 'denied',
  });
  await press('Connect to Nearby band');
  expect(text()).toContain('Retry connection');
  expect(NativeModules.Band.connect).not.toHaveBeenCalled();
  await press('Retry connection');
  expect(bandControlValue()).toContain('Connected');
});

test('cancel releases a pending connection immediately and enables retry', async () => {
  await selectNearbyBand();
  let pending!: Promise<void>;
  NativeModules.Band.connect.mockImplementationOnce(
    () => new Promise(() => {}),
  );
  await act(async () => {
    pending = startNearbyConnection();
  });
  await press('Cancel connection');
  await pending;
  expect(text()).toContain('Connection attempt cancelled.');
  expect(text()).toContain('Retry connection');
  await press('Retry connection');
  expect(bandControlValue()).toContain('Connected');
});

test('stalled cache loading retains authenticated connection and a later sync can recover', async () => {
  await selectNearbyBand();
  jest.useFakeTimers();
  let pending!: Promise<void>;
  let oldCache!: (value: object) => void;
  NativeModules.Band.getHealthCache.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        oldCache = resolve;
      }),
  );
  try {
    await act(async () => {
      pending = startNearbyConnection();
    });
    expect(text()).toContain('Loading saved band data…');
    await act(async () => {
      jest.advanceTimersByTime(8_000);
      await pending;
    });
    expect(bandControlValue()).toContain('Sync needs attention');
    expect(NativeModules.Band.cancelConnectionAttempt).not.toHaveBeenCalled();
    expect(await bandPanelText()).toContain('saved band data timed out');
    await pull();
    expect(bandControlValue()).toContain('Connected');
    expect(NativeModules.Band.readBattery).toHaveBeenCalled();
    await act(async () => {
      oldCache({
        version: 1,
        address: 'AA:BB:CC:DD:EE:FF',
        datasets: {},
        checkpoints: {},
        activity: { steps: 9999 },
        activityAt: Date.now(),
      });
    });
    await press('Back');
    expect(text()).toContain('1,234');
    expect(text()).not.toContain('9,999');
  } finally {
    jest.useRealTimers();
  }
});

test('a failed saved-band reconnect stops retrying automatically and exposes manual retry', async () => {
  jest.useFakeTimers();
  NativeModules.Band.getRememberedBand.mockResolvedValue({
    address: 'AA:BB:CC:DD:EE:FF',
    autoReconnect: true,
    connected: false,
    settings: {},
  });
  NativeModules.Band.reconnectRememberedBand.mockImplementationOnce(
    () => new Promise(() => {}),
  );
  try {
    await act(async () => {
      screen.unmount();
      screen = Renderer.create(<App />);
    });
    expect(NativeModules.Band.reconnectRememberedBand).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(45_000);
    });
    expect(bandControlValue()).toContain('Connection failed');
    await act(async () => {
      jest.advanceTimersByTime(300_000);
    });
    expect(NativeModules.Band.reconnectRememberedBand).toHaveBeenCalledTimes(1);
    await press('Band status');
    await press('Retry connection');
    expect(NativeModules.Band.reconnectRememberedBand).toHaveBeenCalledTimes(2);
    expect(bandControlValue()).toContain('Connected');
  } finally {
    jest.useRealTimers();
  }
});

test('search stays usable after failure without accepting an abandoned connection', async () => {
  await selectNearbyBand();
  NativeModules.Band.connect.mockRejectedValueOnce(
    new Error('Could not connect.'),
  );
  await press('Connect to Nearby band');
  await press('Search for a band');
  await emit({ type: 'state', state: 'scanning' });
  expect(text()).toContain('Searching for bands…');
  await emit({ type: 'state', state: 'disconnected' });
  await emit({
    type: 'device',
    name: 'Nearby band',
    address: 'AA:BB:CC:DD:EE:FF',
    rssi: -50,
  });
  await press('Connect to Nearby band');
  expect(bandControlValue()).toContain('Connected');
});

test('goal rings use saved targets and remain visible offline', async () => {
  await press('Connect your band');
  await press('Search for a band');
  await emit({
    type: 'device',
    name: 'Factory name',
    address: 'AA:BB:CC:DD:EE:FF',
    rssi: -50,
  });
  await press('Connect to Factory name');
  expect(text()).not.toMatch(/veepoo/i);
  await emit({ type: 'state', state: 'connected' });
  await act(async () => {
    screen.root
      .findByType(require('../DeviceFeatures').default)
      .props.onGoalsSaved({ steps: 2000, sleep: 480 });
  });
  await press('Back');
  expect(text()).toContain('62%');
  expect(text()).toContain('1,234 / 2,000 steps');
  await emit({ type: 'state', state: 'disconnected' });
  expect(text()).toContain('62%');
  expect(text()).toContain('Daily goals');
});

test('can return to default connection after entering a custom code', async () => {
  await press('Connect your band');
  await press('Use a custom band code');
  await act(async () => {
    screen.root.findByType(TextInput).props.onChangeText('1234');
  });
  await press('Use default connection');
  await press('Search for a band');
  await emit({
    type: 'device',
    name: 'Factory name',
    address: 'AA:BB:CC:DD:EE:FF',
    rssi: -55,
  });
  await press('Connect to Factory name');
  expect(NativeModules.Band.connect).toHaveBeenCalledWith(
    'AA:BB:CC:DD:EE:FF',
    '0000',
  );
});
test('displays valid pulse reports and retains the last reading after disconnect', async () => {
  await emit({ type: 'state', state: 'connected' });
  await press('Open health');
  await press('Measure heart rate');
  await emit({ type: 'heart', bpm: 72, status: 'STATE_HEART_WEAR_ERROR' });
  expect(text()).toContain('Adjust the band snugly');
  expect(text()).not.toContain('72');
  await emit({ type: 'heart', bpm: 72, status: 'STATE_HEART_NORMAL' });
  expect(text()).toContain('72');
  await emit({ type: 'state', state: 'disconnected' });
  expect(text()).toContain('72');
});

test('heart-rate context changes categories during a measurement and disconnect clears them', async () => {
  await emit({ type: 'state', state: 'connected' });
  await press('Open health');
  await press('Measure heart rate');
  await emit({ type: 'heart', bpm: 72, status: 'STATE_HEART_NORMAL' });
  expect(text()).toContain('Resting-range pulse');
  await press('Heart rate context: At rest');
  expect(text()).toContain('Typical resting range');
  await emit({ type: 'heart', bpm: 120, status: 'STATE_HEART_NORMAL' });
  expect(text()).toContain('Above typical resting range');
  await press('Heart rate context: Active');
  expect(text()).toContain('Active context');
  expect(text()).toContain('Stop measurement');
  await emit({ type: 'heart', bpm: 255, status: 'STATE_HEART_NORMAL' });
  expect(text()).not.toContain('255');
  await emit({ type: 'state', state: 'disconnected' });
  expect(text()).not.toContain('Active context');
});

test('home has an overview and routes to separate pages without disconnecting', async () => {
  expect(text()).toContain('Health insights');
  expect(text()).not.toContain('Measure heart rate');
  expect(text()).not.toContain('Workout controls');
  expect(text()).not.toContain('Read monitoring settings');
  await press('Open workouts');
  expect(text()).toContain('Find your next move.');
  expect(text()).not.toContain('Health insights');
  await press('Back');
  await press('Open settings');
  expect(text()).toContain('User details');
  expect(text()).not.toContain('Height (cm)');
  expect(text()).not.toContain('Workout controls');
  await press('Back');
  expect(text()).not.toContain('GPS & safety');
  expect(text()).toContain('Health insights');
  expect(NativeModules.Band.disconnect).not.toHaveBeenCalled();
});

test('home goals and summary tiles open the matching detail pages', async () => {
  await emit({ type: 'state', state: 'connected' });
  await pull();
  await press('Open steps goal details');
  expect(text()).toContain('Movement');
  expect(text()).toContain('1,234');
  await press('Edit step goal');
  expect(text()).toContain('User details');
  expect(text()).toContain('Height (cm)');
  await press('Back');
  expect(text()).toContain('Movement');
  await press('Back');
  await press('View activity details');
  expect(text()).toContain('Movement');
  await press('Back');
  await press('Open sleep goal details');
  expect(text()).toContain('TIME IN BED');
  await press('Back');
  await press('View latest sleep details');
  expect(text()).toContain('TIME ASLEEP');
  await press('Back');
  await press('View heart rate details');
  expect(text()).toContain('Measure heart rate');
  expect(text()).not.toContain('Rest & recovery');
  expect(text()).not.toContain('Measure temperature');
  await press('Back');
  expect(text()).toContain('Daily goals');
  expect(NativeModules.Band.disconnect).not.toHaveBeenCalled();
});

test('ECG is accessible from home and stays disabled when the band does not support it', async () => {
  await emit({ type: 'state', state: 'connected' });
  await press('Open ecg');
  expect(text()).toContain('ELECTROCARDIOGRAM');
  const start = screen.root.findAll(
    node =>
      node.props.accessibilityLabel === 'Start ECG recording' &&
      typeof node.props.onPress === 'function',
  )[0];
  expect(start.props.disabled).toBe(true);
  await press('Back');
  expect(text()).toContain('Daily goals');
});

test('Back returns to the previous page and retains each page scroll position', async () => {
  const scrollTo = async (y: number) => {
    await act(async () => {
      screen.root.findByType(ScrollView).props.onContentSizeChange(400, 3000);
      screen.root.findByType(ScrollView).props.onScroll({
        nativeEvent: { contentOffset: { x: 0, y } },
      });
    });
  };
  await scrollTo(480);
  await press('Open health');
  await scrollTo(260);
  const monitoring = screen.root.findAll(
    node =>
      node.props.accessibilityRole === 'button' &&
      typeof node.props.onPress === 'function' &&
      node
        .findAllByType(Text)
        .some(
          t =>
            typeof t.props.children === 'string' &&
            t.props.children.startsWith('Monitoring settings'),
        ),
  )[0];
  await act(async () => monitoring.props.onPress());
  expect(text()).toContain('Automatic heart-rate monitoring');
  expect(text()).not.toContain('Height (cm)');
  expect(text()).not.toContain('Reminders');
  await press('Back');
  expect(text()).toContain('Measure heart rate');
  expect(screen.root.findByType(ScrollView).props.contentOffset.y).toBe(260);
  await press('Back');
  expect(text()).toContain('Health insights');
  expect(screen.root.findByType(ScrollView).props.contentOffset.y).toBe(480);
});

test('keeps an advanced measurement alive across navigation and updates home insights', async () => {
  await emit({ type: 'state', state: 'connected' });
  await press('Open health');
  let resolve!: (value: object) => void;
  NativeModules.Band.deviceCommand.mockImplementationOnce(
    () =>
      new Promise(done => {
        resolve = done;
      }),
  );
  const measure = screen.root
    .findAll(
      node =>
        node.props.accessibilityRole === 'button' &&
        typeof node.props.onPress === 'function',
    )
    .find(node =>
      node
        .findAllByType(Text)
        .some(t => t.props.children === 'Measure blood oxygen'),
    )!;
  await act(async () => {
    measure.props.onPress();
  });
  await press('Back');
  expect(text()).toContain('A health measurement is in progress.');
  expect(text()).toContain('Stop active measurement');
  await act(async () => resolve({ oxygen: 98, recordedAt: Date.now() }));
  expect(text()).toContain('Put blood oxygen in context');
  expect(text()).toContain('98 %');
  expect(text()).not.toContain('A health measurement is in progress.');
  await press('Open health');
  expect(text()).toContain('98 %');
  expect(NativeModules.Band.disconnect).not.toHaveBeenCalled();
  await emit({ type: 'state', state: 'disconnected' });
  await press('Back');
  expect(text()).toContain('98 %');
});

test('Activity does not expose the removed step-validation tools', async () => {
  NativeModules.Band.getStepValidationTests = jest.fn(async () => '[]');
  NativeModules.Band.saveStepValidationTests = jest.fn(async () => undefined);
  await emit({ type: 'state', state: 'connected' });
  await pull();
  await press('View activity details');
  expect(text()).not.toContain('Step validation');
  expect(text()).not.toContain('Start step test');
  expect(NativeModules.Band.getStepValidationTests).not.toHaveBeenCalled();
  expect(NativeModules.Band.saveStepValidationTests).not.toHaveBeenCalled();
});

test('requires sign in before scanning or connecting a band', async () => {
  NativeModules.Band.getAccountState.mockResolvedValueOnce('');
  await act(async () => {
    screen.unmount();
    screen = Renderer.create(<App />);
  });
  await press('Band status');
  expect(text()).toContain('Sign in to connect');
  await press('Sign in to connect');
  expect(text()).toContain('Sign in to Weave Band');
  expect(NativeModules.Band.scan).not.toHaveBeenCalled();
  expect(NativeModules.Band.connect).not.toHaveBeenCalled();
});

test('refresh during a workout keeps live recording active without launching history sync', async () => {
  await emit({ type: 'state', state: 'connected' });
  await pull();
  await act(async () =>
    screen.root
      .findByType(require('../DeviceFeatures').default)
      .props.onWorkoutChange({ title: 'Outdoor walk', phase: 'running' }),
  );
  NativeModules.Band.readActivity.mockClear();
  await pull();
  expect(NativeModules.Band.readActivity).not.toHaveBeenCalled();
  expect(bandControlValue()).toContain('Recording');
  expect(text()).not.toContain('Band unavailable.');
});

test('band controls float outside scrolling content and open without reading the band', async () => {
  await emit({ type: 'state', state: 'connected' });
  await pull();
  const control = require('../BandStatusCard').default;
  expect(
    screen.root.findByType(ScrollView).findAllByType(control),
  ).toHaveLength(0);
  expect(
    screen.root.findAllByProps({ testID: 'health-sync-status' }),
  ).toHaveLength(0);
  expect(text()).not.toContain('Choose a section to open');
  expect(text()).not.toContain('Ready for your day');
  NativeModules.Band.readBattery.mockClear();
  NativeModules.Band.readActivity.mockClear();
  await press('Band status');
  expect(text()).toContain('Manage band');
  expect(text()).toContain('Last sync');
  await press('Close band panel');
  expect(NativeModules.Band.readBattery).not.toHaveBeenCalled();
  expect(NativeModules.Band.readActivity).not.toHaveBeenCalled();
});
