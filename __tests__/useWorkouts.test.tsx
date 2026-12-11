import React from 'react';
import {
  AppState,
  DeviceEventEmitter,
  NativeModules,
  type AppStateStatus,
} from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import { useWorkouts, type WorkoutController } from '../useWorkouts';
const api = {
  addListener: jest.fn(),
  removeListeners: jest.fn(),
  deviceCommand: jest.fn(),
};
const run = async (action: () => Promise<void>) => action();
let controller: WorkoutController;
function Harness({
  bandKey,
  connected = true,
  visible = false,
}: {
  bandKey: string;
  connected?: boolean;
  visible?: boolean;
}) {
  controller = useWorkouts({
    bandKey,
    connected,
    visible,
    disabled: false,
    caps: { workouts: true, workoutControl: true },
    run,
  });
  return null;
}
test('GPS workout evidence and routes remain scoped to the band across disconnect and switch', async () => {
  NativeModules.Band = api;
  const record = {
    gpsFormat: true,
    hasGpsInfo: true,
    date: '2026-12-11',
    route: [{ latitude: 25.2, longitude: 51.5, minute: 1, index: 0 }],
  };
  api.deviceCommand.mockResolvedValue([record]);
  let screen!: Renderer.ReactTestRenderer;
  await act(async () => {
    screen = Renderer.create(<Harness bandKey="first" />);
  });
  expect(controller!.gpsSupported).toBeUndefined();
  await act(async () => controller.syncHistory());
  expect(controller!.gpsSupported).toBe(true);
  expect(controller!.history?.[0].route).toEqual(record.route);
  await act(async () =>
    screen.update(<Harness bandKey="first" connected={false} />),
  );
  expect(controller!.history?.[0].route).toEqual(record.route);
  await act(async () => screen.update(<Harness bandKey="second" />));
  expect(controller!.history).toBeUndefined();
  expect(controller!.gpsSupported).toBeUndefined();
  api.deviceCommand.mockResolvedValue([{ gpsFormat: false }]);
  await act(async () => controller.syncHistory());
  expect(controller!.gpsSupported).toBe(false);
  expect(controller!.history?.[0]).not.toHaveProperty('route');
  await act(async () => screen.unmount());
});

test('visible running workouts request live data, avoid duplicate reads, and stop off screen or in background', async () => {
  jest.useFakeTimers();
  const previousState = AppState.currentState;
  AppState.currentState = 'active';
  let appChange!: (state: AppStateStatus) => void;
  const listener = jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_, callback) => {
      appChange = callback;
      return { remove: jest.fn() };
    });
  NativeModules.Band = api;
  api.deviceCommand.mockReset().mockImplementation(async (_, options) =>
    options.control === 'START'
      ? { control: 'START' }
      : {
          runState: 'RUNNING',
          sportDuration: 60,
          distance: 80,
          speed: 4800,
          heartRate: 100,
        },
  );
  let screen!: Renderer.ReactTestRenderer;
  try {
    await act(async () => {
      screen = Renderer.create(<Harness bandKey="live" visible />);
    });
    await act(async () => controller.choose('OUTDOOR_WALK'));
    await act(async () => controller.control('START'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(controller!.session?.data.distance).toBe(80);
    const reads = () =>
      api.deviceCommand.mock.calls.filter(
        ([, options]) => options?.control === 'READ',
      ).length;
    expect(reads()).toBe(1);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    expect(reads()).toBe(1); // Fresh telemetry suppresses redundant BLE requests.
    await act(async () =>
      DeviceEventEmitter.emit('BandEvent', {
        type: 'deviceFeature',
        kind: 'workout',
        data: { runState: 'RUNNING', distance: 100 },
      }),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    expect(reads()).toBe(1);
    await act(async () => appChange('background'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30000);
    });
    expect(reads()).toBe(1);
    await act(async () =>
      screen.update(<Harness bandKey="live" visible={false} />),
    );
    await act(async () => appChange('active'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10000);
    });
    expect(reads()).toBe(1);
  } finally {
    if (screen) await act(async () => screen.unmount());
    listener.mockRestore();
    AppState.currentState = previousState;
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});

test('a delayed live read cannot overlap another read or resurrect a stopped workout', async () => {
  NativeModules.Band = api;
  let finishRead!: (value: object) => void;
  api.deviceCommand.mockReset().mockImplementation(async (_, options) =>
    options.control === 'READ'
      ? new Promise(resolve => {
          finishRead = resolve;
        })
      : { control: options.control },
  );
  let screen!: Renderer.ReactTestRenderer;
  await act(async () => {
    screen = Renderer.create(<Harness bandKey="race" />);
  });
  await act(async () => controller.choose('OUTDOOR_WALK'));
  await act(async () => controller.control('START'));
  let pending!: Promise<void>;
  await act(async () => {
    pending = controller.control('READ', 'OUTDOOR_WALK', true);
  });
  await act(async () => controller.control('READ', 'OUTDOOR_WALK', true));
  expect(
    api.deviceCommand.mock.calls.filter(
      ([, options]) => options.control === 'READ',
    ),
  ).toHaveLength(1);
  await act(async () => controller.control('STOP'));
  await act(async () => {
    finishRead({ runState: 'RUNNING', distance: 80 });
    await pending;
  });
  expect(controller!.session?.phase).toBe('finished');
  expect(controller!.session?.data.distance).toBeUndefined();
  await act(async () => screen.unmount());
});
