import React, { useState } from 'react';
import {
  AccessibilityInfo,
  DeviceEventEmitter,
  NativeModules,
  Text,
  TextInput,
  Modal,
} from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import { lightColors } from '../theme';

const mockAPI = {
  appVersionName: '1.1.7',
  appVersionCode: 9,
  addListener: jest.fn(),
  removeListeners: jest.fn(),
  getFeatures: jest.fn(),
  deviceCommand: jest.fn(),
  cancelDeviceMeasurement: jest.fn(),
};
NativeModules.Band = mockAPI;
const DeviceFeatures = require('../DeviceFeatures').default;
let screen: Renderer.ReactTestRenderer;
const errors: string[] = [];
let refreshFeatures:
  | ((scope?: 'overview' | 'page') => Promise<void>)
  | undefined;
const registerRefresh = (
  refresh?: (scope?: 'overview' | 'page') => Promise<void>,
) => {
  refreshFeatures = refresh;
};
async function pullFeatures() {
  await act(async () => {
    await refreshFeatures?.('page');
  });
}
function Harness({ connected = true }: { connected?: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <DeviceFeatures
      connected={connected}
      disabled={busy}
      colors={lightColors}
      onRefreshReady={registerRefresh}
      run={async (action: () => Promise<void>) => {
        setBusy(true);
        try {
          await action();
        } catch (e) {
          errors.push(String(e));
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}
function text() {
  return screen.root
    .findAllByType(Text)
    .map(n => n.props.children)
    .flat()
    .join(' ');
}
function control(label: string) {
  const node = screen.root
    .findAll(
      n =>
        (n.props.accessibilityRole === 'button' ||
          n.props.accessibilityRole === 'tab' ||
          n.props.accessibilityRole === 'switch') &&
        typeof n.props.onPress === 'function',
    )
    .find(
      n =>
        n.props.accessibilityLabel === label ||
        n
          .findAllByType(Text)
          .some(t => [t.props.children].flat().join('') === label),
    );
  if (!node) throw new Error(`Missing control ${label}`);
  return node;
}
async function press(label: string) {
  await act(async () => {
    await control(label).props.onPress();
  });
}
beforeEach(async () => {
  jest
    .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
    .mockResolvedValue(true);
  jest.clearAllMocks();
  errors.length = 0;
  mockAPI.getFeatures.mockResolvedValue({
    oxygen: true,
    hrvMeasure: false,
    autoMonitoring: true,
    safety: true,
    manualHistory: true,
    workoutControl: true,
    workouts: true,
    firmware: '00.91.01',
    deviceTestVersion: '5973',
  });
  mockAPI.deviceCommand.mockResolvedValue(null);
  mockAPI.cancelDeviceMeasurement.mockReset().mockResolvedValue(undefined);
  await act(async () => {
    screen = Renderer.create(<Harness />);
  });
});
afterEach(async () => {
  await act(async () => screen.unmount());
});

test('ECG uses the shared measurement state and global cancellation handler', async () => {
  mockAPI.getFeatures.mockResolvedValue({
    ecg: true,
    ecgDevice: true,
    ecgMultiLead: false,
  });
  let reject!: (error: unknown) => void;
  mockAPI.deviceCommand.mockImplementation(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  );
  mockAPI.cancelDeviceMeasurement.mockImplementation(async () => {
    reject(Object.assign(new Error('Stopped'), { code: 'CANCELLED' }));
  });
  const measuring = jest.fn();
  let stop: (() => Promise<void>) | undefined;
  await act(async () =>
    screen.update(
      <DeviceFeatures
        connected
        disabled={false}
        colors={lightColors}
        page="ECG"
        run={async (action: () => Promise<void>) => action()}
        onMeasuringChange={measuring}
        onCancelReady={(handler?: () => Promise<void>) => {
          stop = handler;
        }}
      />,
    ),
  );
  await act(async () => {
    control('Start ECG recording').props.onPress();
  });
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('measure', {
    kind: 'ecg',
    sessionId: 1,
  });
  expect(measuring).toHaveBeenLastCalledWith('ecg');
  await act(async () => {
    await stop?.();
  });
  expect(mockAPI.cancelDeviceMeasurement).toHaveBeenCalledTimes(1);
  expect(measuring).toHaveBeenLastCalledWith('');
  expect(text()).toContain('Recording stopped');
});

test('groups related health readings and omits unsupported groups', async () => {
  mockAPI.getFeatures.mockResolvedValue({
    hrvMeasure: true,
    bloodPressure: true,
    oxygen: true,
    temperatureMeasure: true,
  });
  await act(async () => {
    screen.update(
      <DeviceFeatures
        connected
        disabled={false}
        colors={lightColors}
        page="Health"
        run={async (action: () => Promise<void>) => action()}
      />,
    );
  });
  const heart = screen.root.findByProps({ testID: 'health-group-heart' });
  for (const key of ['hrv', 'bloodPressure', 'oxygen']) {
    expect(
      heart.findAllByProps({ testID: `health-metric-${key}` }).length,
    ).toBeGreaterThan(0);
  }
  const body = screen.root.findByProps({ testID: 'health-group-body' });
  expect(
    body.findAllByProps({ testID: 'health-metric-temperature' }).length,
  ).toBeGreaterThan(0);
  expect(
    heart.findAllByProps({ testID: 'health-metric-temperature' }),
  ).toHaveLength(0);
  expect(
    screen.root.findAllByProps({ testID: 'health-group-blood' }),
  ).toHaveLength(0);
});

test('heart monitoring opens only pulse settings and saves to the band', async () => {
  mockAPI.deviceCommand.mockImplementation(async (action: string) =>
    action === 'readAuto'
      ? [
          {
            funType: 'PULSE_RATE',
            switchOpen: true,
            measureInterval: 30,
            intervalModify: true,
          },
          { funType: 'BLOOD_OXYGEN', switchOpen: false, measureInterval: 60 },
        ]
      : null,
  );
  await act(async () => {
    screen.update(
      <DeviceFeatures
        connected
        disabled={false}
        colors={lightColors}
        page="Heart monitoring"
        run={async (action: () => Promise<void>) => action()}
      />,
    );
  });
  expect(text()).toContain('Automatic heart-rate monitoring');
  expect(text()).not.toContain('Profile & goals');
  expect(text()).not.toContain('Blood oxygen');
  const save = screen.root.findAll(
    node =>
      node.props.accessibilityRole === 'button' &&
      typeof node.props.onPress === 'function' &&
      node
        .findAllByType(Text)
        .some(
          t =>
            typeof t.props.children === 'string' &&
            t.props.children.startsWith('Save ') &&
            t.props.children.endsWith(' monitoring'),
        ),
  )[0];
  await act(async () => save.props.onPress());
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('setAuto', {
    kind: 'PULSE_RATE',
    enabled: true,
    interval: 30,
  });
});

test('enables only measurements advertised by the connected firmware', async () => {
  expect(control('Measure blood oxygen').props.disabled).toBe(false);
  expect(text()).not.toContain('Measure hrv');
  await act(async () => screen.update(<Harness connected={false} />));
  expect(text()).not.toContain('Measure blood oxygen');
});
test('shows a returned reading and clears it after disconnect', async () => {
  mockAPI.deviceCommand.mockResolvedValueOnce({
    oxygen: 98,
    recordedAt: Date.now(),
  });
  await press('Measure blood oxygen');
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('measure', {
    kind: 'oxygen',
  });
  expect(text()).toContain('98 %');
  await act(async () => screen.update(<Harness connected={false} />));
  expect(text()).not.toContain('98 %');
});

test('temperature and HRV checks use their own commands without inventing HRV units', async () => {
  mockAPI.getFeatures.mockResolvedValue({
    temperatureMeasure: true,
    hrvMeasure: true,
  });
  await act(async () => screen.update(<Harness connected={false} />));
  await act(async () => screen.update(<Harness connected />));
  mockAPI.deviceCommand.mockImplementation(async (action, options) =>
    action === 'measure'
      ? {
          [options.kind]: options.kind === 'temperature' ? 36.4 : 48,
          recordedAt: Date.now(),
        }
      : null,
  );
  await press('Measure temperature');
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('measure', {
    kind: 'temperature',
  });
  expect(text()).toContain('36.4 °C');
  await press('Measure HRV');
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('measure', {
    kind: 'hrv',
  });
  expect(text()).toContain('Band HRV 48');
  expect(text()).not.toContain('48 ms');
});

test('history-only firmware shows saved temperature and HRV without measurement buttons', async () => {
  mockAPI.getFeatures.mockResolvedValue({ temperature: true, hrv: true });
  mockAPI.deviceCommand.mockImplementation(async action =>
    action === 'heartHistory'
      ? [
          {
            date: '2026-12-08',
            clock: '10:30',
            values: {
              temperature: 36.5,
              hrv: 42,
            },
          },
        ]
      : null,
  );
  await act(async () => screen.update(<Harness connected={false} />));
  await act(async () => screen.update(<Harness connected />));
  expect(text()).toContain('36.5 °C');
  expect(text()).toContain('Band HRV 42');
  expect(text()).toContain('Recorded');
  expect(text()).not.toContain('Measure temperature');
  expect(text()).not.toContain('Measure HRV');
  expect(
    mockAPI.deviceCommand.mock.calls.some(call => call[0] === 'measure'),
  ).toBe(false);
});
test('keeps measurement cancellation available while another command is blocked', async () => {
  let resolve!: (value: unknown) => void;
  mockAPI.deviceCommand.mockImplementationOnce(
    () =>
      new Promise(done => {
        resolve = done;
      }),
  );
  await act(async () => {
    control('Measure blood oxygen').props.onPress();
  });
  await press('Stop blood oxygen measurement');
  expect(mockAPI.cancelDeviceMeasurement).toHaveBeenCalledTimes(1);
  await act(async () => resolve(null));
});
test('ignores results that arrive after disconnecting and reconnecting', async () => {
  let resolve!: (value: unknown) => void;
  mockAPI.deviceCommand.mockImplementationOnce(
    () =>
      new Promise(done => {
        resolve = done;
      }),
  );
  await act(async () => {
    control('Measure blood oxygen').props.onPress();
  });
  await act(async () => screen.update(<Harness connected={false} />));
  await act(async () => screen.update(<Harness connected />));
  await act(async () => resolve({ oxygen: 99, recordedAt: Date.now() }));
  expect(text()).not.toContain('99 %');
});
test('omits raw history tools and unsupported measurement controls', async () => {
  expect(text()).not.toContain('Sync daily health history');
  expect(text()).not.toContain('Sync saved measurements');
  expect(text()).not.toContain('Measure hrv');
});

test('writes monitoring changes then reads the confirmed settings sequentially', async () => {
  await press('Settings');
  const initial = [
    {
      funType: 'BLOOD_OXYGEN',
      switchOpen: false,
      intervalModify: true,
      measureInterval: 30,
      currentStartMinute: 0,
      currentEndMinute: 1439,
      lowOxygenAlertSwitch: 0,
    },
  ];
  mockAPI.deviceCommand.mockResolvedValueOnce(initial);
  await pullFeatures();
  const input = screen.root
    .findAllByType(TextInput)
    .find(
      n => n.props.accessibilityLabel === 'Interval minutes for Blood oxygen',
    )!;
  await act(async () => input.props.onChangeText('60'));
  mockAPI.deviceCommand
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce([{ ...initial[0], measureInterval: 60 }]);
  await press('Save blood oxygen monitoring');
  expect(mockAPI.deviceCommand.mock.calls.slice(-2)).toEqual([
    [
      'setAuto',
      {
        kind: 'BLOOD_OXYGEN',
        enabled: false,
        interval: 60,
        lowOxygenAlert: false,
      },
    ],
    ['readAuto', {}],
  ]);
  expect(text()).toContain('Automatic monitoring saved');
  await press('Done');
  expect(text()).not.toContain('Automatic monitoring saved');
});

test('save failures show an error modal without claiming success', async () => {
  await press('Settings');
  mockAPI.deviceCommand.mockResolvedValueOnce([
    {
      funType: 'BLOOD_OXYGEN',
      switchOpen: false,
      intervalModify: true,
      measureInterval: 30,
      currentStartMinute: 0,
      currentEndMinute: 1439,
    },
  ]);
  await pullFeatures();
  mockAPI.deviceCommand.mockRejectedValueOnce(
    new Error('Band rejected the change'),
  );
  await press('Save blood oxygen monitoring');
  expect(text()).toContain('Couldn’t save settings');
  expect(text()).toContain('Band rejected the change');
  expect(text()).not.toContain('Automatic monitoring saved');
  await press('Back to settings');
  expect(text()).not.toContain('Band rejected the change');
});

test('a failed read after a confirmed save reports the partial outcome', async () => {
  await press('Settings');
  mockAPI.deviceCommand.mockResolvedValueOnce([
    {
      funType: 'BLOOD_OXYGEN',
      switchOpen: false,
      intervalModify: true,
      measureInterval: 30,
      currentStartMinute: 0,
      currentEndMinute: 1439,
    },
  ]);
  await pullFeatures();
  mockAPI.deviceCommand
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new Error('Read timed out'));
  await press('Save blood oxygen monitoring');
  expect(text()).toContain('Saved, but refresh failed');
  expect(text()).not.toContain('Couldn’t save settings');
});
test('selects profile wheels and saves sleep hours and minutes as band minutes', async () => {
  await press('Settings');
  expect(text()).not.toContain('Height (cm)');
  await press('User details');
  const open = async (label: string) => {
    await act(async () => {
      screen.root
        .findAll(
          n =>
            n.props.accessibilityLabel === label &&
            typeof n.props.onPress === 'function',
        )[0]
        .props.onPress();
    });
  };
  await open('Select height');
  await press('Done');
  await open('Select weight');
  await press('Done');
  await open('Select sleep goal');
  await act(async () => {
    screen.root
      .findByProps({ testID: 'wheel-Hours' })
      .props.onScroll({ nativeEvent: { contentOffset: { y: 6 * 48 } } });
    screen.root
      .findByProps({ testID: 'wheel-Minutes' })
      .props.onScroll({ nativeEvent: { contentOffset: { y: 30 * 48 } } });
  });
  await press('Done');
  expect(text()).toContain('07:30');
  await open('Select sleep goal');
  await act(async () => {
    screen.root
      .findByProps({ testID: 'wheel-Minutes' })
      .props.onScroll({ nativeEvent: { contentOffset: { y: 45 * 48 } } });
  });
  await press('Cancel');
  expect(text()).toContain('07:30');
  await act(async () => {
    screen.root
      .findAllByType(TextInput)
      .find(n => n.props.accessibilityLabel === 'Age (years)')!
      .props.onChangeText('32');
    screen.root
      .findAllByType(TextInput)
      .find(n => n.props.accessibilityLabel === 'Daily step goal')!
      .props.onChangeText('8000');
  });
  await press('Male');
  await press('Save profile and goals');
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('profile', {
    height: 170,
    weight: 70,
    sleep: 450,
    age: 32,
    steps: 8000,
    male: true,
  });
  expect(text()).toContain('Goals updated');
  expect(text()).toContain('07:30');
  await press('Done');
  expect(text()).not.toContain('Goals updated');
});

test('cycle UI and band reads are hidden for male profiles and restored for female profiles', async () => {
  mockAPI.getFeatures.mockResolvedValue({ women: true });
  const render = (male: boolean) => (
    <DeviceFeatures
      connected
      disabled={false}
      colors={lightColors}
      page="Cycle"
      accountProfile={{ male }}
      onRefreshReady={registerRefresh}
      run={async (action: () => Promise<void>) => action()}
    />
  );
  await act(async () => {
    screen.unmount();
    screen = Renderer.create(render(true));
  });
  await pullFeatures();
  expect(
    screen.root.findAllByProps({ testID: 'cycle-calendar-card' }),
  ).toHaveLength(0);
  expect(
    mockAPI.deviceCommand.mock.calls.some(call => call[0] === 'readWomen'),
  ).toBe(false);
  await act(async () => screen.update(render(false)));
  expect(
    screen.root.findAllByProps({ testID: 'cycle-calendar-card' }).length,
  ).toBeGreaterThan(0);
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('readWomen', {});
});

test('body composition guides second-button contact and reports actual contact loss', async () => {
  mockAPI.getFeatures.mockResolvedValue({ bodyComposition: true });
  await act(async () => {
    screen.unmount();
    screen = Renderer.create(<Harness />);
  });
  expect(text()).toContain('Touch the second button');
  let resolve!: (value: unknown) => void;
  mockAPI.deviceCommand.mockImplementationOnce(
    () =>
      new Promise(done => {
        resolve = done;
      }),
  );
  await act(async () => {
    control('Measure body composition').props.onPress();
  });
  await act(async () => {
    DeviceEventEmitter.emit('BandEvent', {
      type: 'featureContact',
      kind: 'bodyComposition',
      contact: false,
    });
    DeviceEventEmitter.emit('BandEvent', {
      type: 'featureProgress',
      kind: 'bodyComposition',
      progress: 37,
    });
  });
  expect(text()).toContain('Restore contact with the second button');
  expect(
    screen.root.findAll(
      node =>
        node.props.accessibilityLabel ===
          'Body composition measurement progress' &&
        node.props.accessibilityValue?.now === 37,
    ).length,
  ).toBeGreaterThan(0);
  await press('Stop body composition measurement');
  expect(mockAPI.cancelDeviceMeasurement).toHaveBeenCalled();
  await act(async () => resolve(null));
});

test('has dedicated workout screens and keeps an active session across navigation', async () => {
  expect(text()).not.toContain('Refresh device features');
  await press('Workouts');
  await press('Open outdoor walk');
  mockAPI.deviceCommand.mockResolvedValueOnce({
    control: 'START',
    sportType: 'OUTDOOR_WALK',
  });
  await press('Start workout');
  expect(text()).toContain('Workout in progress');
  await act(async () =>
    DeviceEventEmitter.emit('BandEvent', {
      type: 'deviceFeature',
      kind: 'workout',
      data: {
        sportType: 'OUTDOOR_WALK',
        runState: 'RUNNING',
        sportDuration: 125,
        distance: 1500,
        calories: 12500,
        heartRate: 126,
        pace: 330,
      },
    }),
  );
  expect(text()).toContain('1.50');
  expect(text()).toContain('12.5');
  expect(text()).toContain('10.9');
  expect(text()).toContain('km/h');
  expect(text()).not.toContain('min/km');
  await press('Settings');
  await press('Workouts');
  expect(text()).toContain('Workout in progress');
  expect(text()).toContain('1.50');
  mockAPI.deviceCommand.mockResolvedValueOnce({
    control: 'PAUSE',
    sportType: 'OUTDOOR_WALK',
  });
  await press('Pause workout');
  expect(text()).toContain('Paused');
  mockAPI.deviceCommand.mockResolvedValueOnce({
    control: 'RESUME',
    sportType: 'OUTDOOR_WALK',
  });
  await press('Resume workout');
  await press('Finish workout');
  mockAPI.deviceCommand.mockResolvedValueOnce({
    control: 'STOP',
    sportType: 'OUTDOOR_WALK',
  });
  await press('End workout');
  expect(text()).toContain('Workout complete');
  expect(mockAPI.deviceCommand).toHaveBeenLastCalledWith('workout', {
    sport: 'OUTDOOR_WALK',
    control: 'STOP',
  });
});

test('fitness shows only heart rate, duration and energy while real readings change after Start', async () => {
  await press('Workouts');
  await press('Open fitness');
  mockAPI.deviceCommand.mockResolvedValueOnce({
    control: 'START',
    sportType: 'FITNESS',
  });
  await press('Start workout');
  for (const bpm of [112, 138]) {
    await act(async () =>
      DeviceEventEmitter.emit('VeepooLiveWorkoutUpdate', {
        sportType: 'FITNESS',
        runState: 'RUNNING',
        durationSeconds: 90,
        heartRateBpm: bpm,
        heartMeasuredAt: Date.now(),
        measuredAt: Date.now(),
        calories: 18.5,
        steps: 5000,
        distanceMeters: 2600,
        clockOnly: false,
      }),
    );
    expect(text()).toContain(String(bpm));
  }
  const readings = screen.root.findAll(
    n =>
      typeof n.props.testID === 'string' &&
      n.props.testID.startsWith('workout-reading-'),
  );
  expect([...new Set(readings.map(n => n.props.testID))].sort()).toEqual([
    'workout-reading-duration',
    'workout-reading-energy',
    'workout-reading-heart',
  ]);
  expect(text()).toContain('18.5');
  expect(text()).not.toContain('Heart-rate trend');
  expect(text()).not.toContain('Recent peak');
  expect(text()).not.toContain('Recent sessions');
});

test('failed start and stale acknowledgments do not create a running workout', async () => {
  await press('Workouts');
  await press('Open cycling');
  expect(text()).toContain('Speed');
  mockAPI.deviceCommand.mockRejectedValueOnce(
    new Error('Unsupported activity'),
  );
  await press('Start workout');
  expect(text()).toContain('Unsupported activity');
  expect(text()).not.toContain('Workout in progress');
  let complete!: (value: unknown) => void;
  mockAPI.deviceCommand.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        complete = resolve;
      }),
  );
  await act(async () => {
    control('Start workout').props.onPress();
  });
  await act(async () => screen.update(<Harness connected={false} />));
  await act(async () =>
    complete({ control: 'START', sportType: 'OUTDOOR_RIDING' }),
  );
  expect(text()).not.toContain('Workout in progress');
});

test('saved sessions open a summary with activity-specific metrics', async () => {
  await press('Workouts');
  mockAPI.deviceCommand.mockResolvedValueOnce([
    {
      sportType: 7,
      sportKey: 'OUTDOOR_RIDING',
      gpsFormat: true,
      date: '2026-12-08',
      sportTime: 1800,
      distance: 6000,
      calories: 150000,
      averRate: 120,
    },
  ]);
  await pullFeatures();
  await press('Open saved cycling 1');
  expect(text()).toContain('SAVED SESSION');
  expect(text()).toContain('00:30:00');
  expect(text()).toContain('6.00');
  expect(text()).toContain('Average speed');
  expect(text()).toContain('12.0');
  expect(text()).not.toContain('Start cycling');
});

test('hides coordinates when GPS has no valid position', async () => {
  await press('Safety');
  await act(async () =>
    DeviceEventEmitter.emit('BandEvent', {
      type: 'deviceFeature',
      kind: 'location',
      data: { state: 'INVALID_POSITION', latitude: 0, longitude: 0 },
    }),
  );
  expect(text()).not.toContain('0.000000');
  await act(async () =>
    DeviceEventEmitter.emit('BandEvent', {
      type: 'deviceFeature',
      kind: 'location',
      data: { state: 'VALID_POSITION', latitude: 12.5, longitude: 77.5 },
    }),
  );
  expect(text()).toContain('12.500000');
  expect(text()).toContain('does not place emergency calls');
});

test('shows temperature, HRV, and blood pressure cards disabled when disconnected', async () => {
  await act(async () => screen.update(<Harness connected={false} />));
  expect(control('Measure temperature').props.disabled).toBe(true);
  expect(control('Measure HRV').props.disabled).toBe(true);
  expect(control('Measure blood pressure').props.disabled).toBe(true);
  expect(text()).toContain('Connect your band to take a reading.');
});

test('measures temperature, HRV, and blood pressure when supported', async () => {
  mockAPI.getFeatures.mockResolvedValue({
    temperatureMeasure: true,
    hrvMeasure: true,
    bloodPressure: true,
  });
  await act(async () => {
    screen.unmount();
    screen = Renderer.create(<Harness />);
  });
  mockAPI.deviceCommand
    .mockResolvedValueOnce({ temperature: 36.6, recordedAt: Date.now() })
    .mockResolvedValueOnce({ hrv: 48, recordedAt: Date.now() })
    .mockResolvedValueOnce({
      systolic: 118,
      diastolic: 76,
      recordedAt: Date.now(),
    });
  await press('Measure temperature');
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('measure', {
    kind: 'temperature',
  });
  expect(text()).toContain('36.6 °C');

  await press('Measure HRV');
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('measure', {
    kind: 'hrv',
  });
  expect(text()).toContain('Band HRV 48');

  await press('Measure blood pressure');
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('measure', {
    kind: 'bloodPressure',
  });
  expect(text()).toContain('118 mmHg');
  expect(text()).toContain('76 mmHg');
});

test('shows app version in settings', async () => {
  await press('Settings');
  expect(text()).toContain('App version');
  expect(text()).toContain('1.1.7 (9)');
  expect(text()).toContain('Band firmware');
  expect(text()).toContain('00.91.01');
  expect(text()).toContain('(5973)');
  expect(text()).toContain('Sports activities');
  expect(text()).toContain('Workout modes in this app');
  expect(text()).toContain('Total modes on your band');
  expect(text()).toContain('Not reported');
});

test('Health shows glucose and cholesterol once across overlapping saved snapshots', async () => {
  const snapshot = {
    glucose: 5.6,
    bloodComponents: { tCHO: 5.2, glucose: 5.6 },
    bodyComponent: { bMI: 22 },
    recordedAt: 1700000000000,
  };
  await act(async () =>
    screen.update(
      <DeviceFeatures
        connected={false}
        disabled={false}
        colors={lightColors}
        page="Health"
        savedSettings={{
          readings: {
            glucose: snapshot,
            bloodComponents: snapshot,
            bodyComposition: snapshot,
          },
        }}
        run={async (action: () => Promise<void>) => action()}
      />,
    ),
  );
  const labels = screen.root
    .findAllByType(Text)
    .map(node => node.props.children);
  expect(labels.filter(label => label === 'Total cholesterol')).toHaveLength(1);
  expect(labels.filter(label => label === 'Blood glucose')).toHaveLength(1);
  expect(labels.filter(label => label === '5.6 mmol/L')).toHaveLength(1);
  expect(labels.filter(label => label === '5.2 mmol/L')).toHaveLength(1);
  expect(text()).toContain('BMI');
});

test('shows saved previous readings and runs a full check only on demand', async () => {
  const onSettingsChanged = jest.fn();
  mockAPI.getFeatures.mockResolvedValue({
    temperatureMeasure: true,
    oxygen: true,
  });
  mockAPI.deviceCommand.mockImplementation(async (action, options) => {
    if (action === 'measure') {
      return options.kind === 'temperature'
        ? { temperature: 36.7, recordedAt: Date.now() }
        : { oxygen: 99, recordedAt: Date.now() };
    }
    return null;
  });
  await act(async () => {
    screen.update(
      <DeviceFeatures
        connected={false}
        disabled={false}
        colors={lightColors}
        page="Health"
        savedSettings={{
          readings: {
            temperature: { temperature: 36.5, recordedAt: 1700000000000 },
            bloodPressure: {
              systolic: 120,
              diastolic: 80,
              recordedAt: 1700000000000,
            },
          },
        }}
        onSettingsChanged={onSettingsChanged}
        run={async (action: () => Promise<void>) => action()}
      />,
    );
  });
  expect(text()).toContain('36.5 °C');
  expect(text()).toContain('120 mmHg');
  expect(text()).toContain('80 mmHg');

  await act(async () => {
    screen.update(
      <DeviceFeatures
        connected
        disabled={false}
        colors={lightColors}
        page="Health"
        savedSettings={{
          readings: {
            temperature: { temperature: 36.5, recordedAt: 1700000000000 },
          },
        }}
        onSettingsChanged={onSettingsChanged}
        run={async (action: () => Promise<void>) => action()}
      />,
    );
  });

  expect(text()).not.toContain('Periodic monitoring');
  expect(text()).not.toContain('15 min');
  expect(text()).toContain('Automatic monitoring is handled by your band');

  await press('Run all checks now');
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('measure', {
    kind: 'temperature',
  });
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('measure', {
    kind: 'oxygen',
  });
  expect(text()).toContain('36.7 °C');
  expect(text()).toContain('99 %');
});

test('reads and toggles band sensor auto-detect and SpO2 auto-detect in settings', async () => {
  const onSettingsChanged = jest.fn();
  mockAPI.getFeatures.mockResolvedValue({ oxygen: true });
  mockAPI.deviceCommand.mockImplementation(async (action, options) => {
    if (action === 'readCustomAuto') {
      return {
        heart: { supported: true, enabled: false },
        bp: { supported: true, enabled: true },
        hrv: { supported: true, enabled: false },
        temperature: { supported: true, enabled: false },
        stress: { supported: false, enabled: false },
      };
    }
    if (action === 'readSpo2Auto') {
      return {
        supported: true,
        enabled: false,
        startHour: 0,
        startMinute: 0,
        endHour: 23,
        endMinute: 59,
      };
    }
    if (action === 'setCustomAuto') {
      return {
        heart: { supported: true, enabled: false },
        bp: { supported: true, enabled: true },
        hrv: { supported: true, enabled: Boolean(options.hrv) },
        temperature: { supported: true, enabled: false },
        stress: { supported: false, enabled: false },
      };
    }
    if (action === 'setSpo2Auto') {
      return {
        supported: true,
        enabled: Boolean(options.enabled),
        startHour: options.startHour,
        startMinute: options.startMinute,
        endHour: options.endHour,
        endMinute: options.endMinute,
      };
    }
    return null;
  });

  await act(async () => {
    screen.update(
      <DeviceFeatures
        connected
        disabled={false}
        colors={lightColors}
        page="Settings"
        onRefreshReady={registerRefresh}
        onSettingsChanged={onSettingsChanged}
        run={async (action: () => Promise<void>) => action()}
      />,
    );
  });
  await pullFeatures();

  expect(text()).toContain('Band sensor auto-detect');
  expect(text()).toContain('Auto HRV');
  expect(text()).toContain('Auto temperature');
  expect(text()).toContain('Auto blood oxygen (SpO₂)');
  expect(text()).not.toContain('Auto stress');

  await press('Auto HRV');
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('setCustomAuto', {
    hrv: true,
  });
  expect(screen.root.findAllByType(Modal)).toHaveLength(0);

  await press('Auto blood oxygen (SpO₂)');
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('setSpo2Auto', {
    enabled: true,
    startHour: 0,
    startMinute: 0,
    endHour: 23,
    endMinute: 59,
  });
  expect(onSettingsChanged).toHaveBeenCalled();
});

test('toggles phone call and message alerts in settings', async () => {
  const onCallAlertsChange = jest.fn();
  await act(async () => {
    screen.update(
      <DeviceFeatures
        connected
        disabled={false}
        colors={lightColors}
        page="Settings"
        callAlerts={false}
        onCallAlertsChange={onCallAlertsChange}
        run={async (action: () => Promise<void>) => action()}
      />,
    );
  });
  expect(text()).toContain('Calls & notifications');
  expect(text()).not.toContain('Test call alert');
  await press('Alert band on calls & messages');
  expect(onCallAlertsChange).toHaveBeenCalledWith(true);
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('enableCallAlerts', {
    enabled: true,
  });
});

test('renders cycle calendar and dedicated reminders page', async () => {
  mockAPI.getFeatures.mockResolvedValue({ women: true, reminders: true });
  await act(async () => {
    screen.update(
      <DeviceFeatures
        connected
        disabled={false}
        colors={lightColors}
        page="Cycle"
        run={async (action: () => Promise<void>) => action()}
      />,
    );
  });
  expect(text()).toContain('Menstrual phase');
  expect(text()).toContain('Period');
  expect(text()).toContain('Fertile');
  expect(text()).toContain('Ovulation');
  await press('Save cycle settings');
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith(
    'setWomen',
    expect.objectContaining({ period: 5, cycle: 28 }),
  );
});

test('legacy app schedules never run checks in the foreground', async () => {
  jest.useFakeTimers();
  try {
    await act(async () =>
      screen.update(
        <DeviceFeatures
          connected
          disabled={false}
          colors={lightColors}
          page="Health"
          savedSettings={{ ...{ periodicInterval: 15 } }}
          run={async (action: () => Promise<void>) => action()}
        />,
      ),
    );
    mockAPI.deviceCommand.mockClear();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60 * 60 * 1000);
    });
    expect(
      mockAPI.deviceCommand.mock.calls.filter(call => call[0] === 'measure'),
    ).toHaveLength(0);
    expect(text()).not.toContain('15 min');
    expect(text()).toContain('Run all checks now');
  } finally {
    jest.useRealTimers();
  }
});

test('auto-detect rows survive partial reads and errors stay inline without a modal', async () => {
  const saved = {
    customAuto: {
      heart: { supported: true, enabled: false },
      hrv: { supported: true, enabled: true },
    },
  };
  mockAPI.deviceCommand.mockImplementation(async action =>
    action === 'readCustomAuto'
      ? { heart: { supported: true, enabled: false } }
      : null,
  );
  await act(async () =>
    screen.update(
      <DeviceFeatures
        connected
        disabled={false}
        colors={lightColors}
        page="Settings"
        savedSettings={saved}
        onRefreshReady={registerRefresh}
        run={async (action: () => Promise<void>) => action()}
        settingsKey="band-a"
      />,
    ),
  );
  await pullFeatures();
  expect(text()).toContain('Auto HRV');
  mockAPI.deviceCommand.mockRejectedValueOnce(
    new Error('Band rejected this change'),
  );
  await press('Auto heart rate');
  expect(text()).toContain('Band rejected this change');
  expect(control('Auto heart rate').props.accessibilityState.checked).toBe(
    false,
  );
  expect(screen.root.findAllByType(Modal)).toHaveLength(0);
  await act(async () =>
    screen.update(
      <DeviceFeatures
        connected
        disabled={false}
        colors={lightColors}
        page="Settings"
        run={async (action: () => Promise<void>) => action()}
        settingsKey="band-b"
      />,
    ),
  );
  expect(text()).not.toContain('Auto HRV');
});

test('stopping a manual full check prevents the remaining measurements', async () => {
  mockAPI.getFeatures.mockResolvedValue({
    temperatureMeasure: true,
    oxygen: true,
  });
  await act(async () => screen.update(<Harness connected={false} />));
  await act(async () => screen.update(<Harness connected />));
  let reject!: (error: unknown) => void;
  mockAPI.deviceCommand.mockImplementation(action =>
    action === 'measure'
      ? new Promise((_, fail) => {
          reject = fail;
        })
      : Promise.resolve(null),
  );
  mockAPI.cancelDeviceMeasurement.mockImplementation(async () =>
    reject(Object.assign(new Error('Stopped'), { code: 'CANCELLED' })),
  );
  let pending!: Promise<void>;
  await act(async () => {
    pending = control('Run all checks now').props.onPress();
  });
  await press('Stop all checks');
  await act(async () => {
    await pending;
  });
  expect(
    mockAPI.deviceCommand.mock.calls.filter(call => call[0] === 'measure'),
  ).toHaveLength(1);
  expect(text()).toContain('Run all checks now');
});

test('renaming opens modal from settings and shows success after confirmation', async () => {
  mockAPI.deviceCommand.mockImplementation(async (action, options) =>
    action === 'renameBand' ? { bandName: options.name } : null,
  );
  await press('Settings');
  await press('Band name: Band');
  const input = screen.root.findByProps({
    accessibilityLabel: 'New band name',
  });
  await act(async () => input.props.onChangeText('vanta'));
  expect(
    mockAPI.deviceCommand.mock.calls.some(call => call[0] === 'renameBand'),
  ).toBe(false);
  await press('Rename band');
  expect(mockAPI.deviceCommand).toHaveBeenCalledWith('renameBand', {
    name: 'vanta',
  });
  expect(text()).toContain('vanta');
  expect(text()).not.toContain('Vanta');
  expect(text()).toContain('Band renamed');
});

test('Settings keeps User details and has no experimental Labs entry', async () => {
  await press('Settings');
  expect(text()).toContain('User details');
  expect(text()).not.toContain('Labs');
  expect(text()).not.toContain('Wear detection');
});
