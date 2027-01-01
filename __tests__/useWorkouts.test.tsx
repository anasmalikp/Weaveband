import React from 'react';
import {
  AppState,
  DeviceEventEmitter,
  NativeModules,
  type AppStateStatus,
} from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import { useWorkouts, type WorkoutController } from '../useWorkouts';
import { workoutMetrics } from '../workouts';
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
  expect(api.deviceCommand).toHaveBeenLastCalledWith('workoutHistory', {
    force: true,
  });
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

test('useWorkouts merges backend auto_detected workouts and supports confirming/relabeling', async () => {
  NativeModules.Band = api;
  api.deviceCommand.mockReset().mockResolvedValue([]);
  const originalFetch = globalThis.fetch;
  const mockFetch = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      text: async () =>
        JSON.stringify({
          workouts: [
            {
              startTime: '2026-12-13T10:00:00.000Z',
              endTime: '2026-12-13T10:20:00.000Z',
              sportType: 'Walking / Cycling',
              source: 'auto_detected',
              confirmed: false,
              strainScore: 9.4,
              durationSeconds: 1200,
              avgHeartRateBpm: 134,
            },
          ],
        }),
    })
    .mockResolvedValueOnce({
      ok: true,
      text: async () =>
        JSON.stringify({
          workout: {
            startTime: '2026-12-13T10:00:00.000Z',
            endTime: '2026-12-13T10:20:00.000Z',
            sportType: 'Cycling',
            source: 'auto_detected',
            confirmed: true,
            strainScore: 9.4,
            durationSeconds: 1200,
            avgHeartRateBpm: 134,
          },
        }),
    });
  globalThis.fetch = mockFetch as unknown as typeof fetch;

  let screen!: Renderer.ReactTestRenderer;
  try {
    await act(async () => {
      screen = Renderer.create(
        <HarnessWithCloud
          bandKey="vigor"
          cloud={{
            backendUrl: 'https://example.test',
            token: 'jwt-1',
            bandAddress: 'AA:BB:CC:DD:EE:01',
          }}
        />,
      );
    });
    expect(controller!.history).toHaveLength(1);
    expect(controller!.history?.[0].source).toBe('auto_detected');
    expect(controller!.history?.[0].confirmed).toBe(false);
    expect(controller!.history?.[0].strainScore).toBe(9.4);

    await act(async () => {
      await controller.confirmOrRelabel(controller!.history![0], {
        sportType: 'Cycling',
        confirmed: true,
      });
    });
    expect(controller!.history?.[0].sportType).toBe('Cycling');
    expect(controller!.history?.[0].confirmed).toBe(true);
  } finally {
    globalThis.fetch = originalFetch;
    if (screen) await act(async () => screen.unmount());
  }
});

function HarnessWithCloud({
  bandKey,
  cloud,
}: {
  bandKey: string;
  cloud: { backendUrl: string; token: string; bandAddress: string };
}) {
  controller = useWorkouts({
    bandKey,
    connected: true,
    visible: true,
    disabled: false,
    caps: { workouts: true, workoutControl: true, workoutGps: true },
    run,
    cloud,
  });
  return null;
}

test('a matched saved band workout retains backend heart summaries when its header is empty', async () => {
  NativeModules.Band = api;
  const start = '2026-12-28T07:00:00.000Z';
  api.deviceCommand.mockReset().mockResolvedValue([
    {
      recordedAtUtc: start,
      sportType: 'FITNESS',
      avgHeartRate: 0,
      averRate: 0,
    },
  ]);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: true,
    text: async () =>
      JSON.stringify({
        workouts: [
          {
            startTime: start,
            sportType: 'FITNESS',
            source: 'manual',
            confirmed: true,
            avgHeartRateBpm: 128,
            maxHeartRateBpm: 145,
          },
        ],
      }),
  }) as unknown as typeof fetch;
  let screen!: Renderer.ReactTestRenderer;
  try {
    await act(async () => {
      screen = Renderer.create(
        <HarnessWithCloud
          bandKey="heart-merge"
          cloud={{
            backendUrl: 'https://example.test',
            token: 'test',
            bandAddress: 'AA:BB:CC:DD:EE:01',
          }}
        />,
      );
    });
    await act(async () => controller.syncHistory());
    expect(controller.history).toHaveLength(1);
    expect(
      workoutMetrics(controller.history![0], false).find(m => m.key === 'heart')
        ?.value,
    ).toBe('128');
  } finally {
    if (screen) await act(async () => screen.unmount());
    globalThis.fetch = originalFetch;
  }
});

test('useWorkouts subscribes to VeepooLiveWorkoutUpdate and phone GPS before START and saves route on STOP', async () => {
  const startWatch = jest.fn(async () => {});
  const stopWatch = jest.fn(async () => {});
  NativeModules.Band = {
    ...api,
    startLocationWatch: startWatch,
    stopLocationWatch: stopWatch,
    nativeWorkoutTelemetry: true,
  };
  api.deviceCommand.mockReset().mockImplementation(async (_, options) => ({
    control: options.control,
    runState: options.control === 'STOP' ? 'FINISHED' : 'RUNNING',
    stepCount: 4321,
  }));
  const originalFetch = globalThis.fetch;
  const mockFetch = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify({ workouts: [] }),
    })
    .mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify({ ok: true, saved: 1, workouts: [] }),
    });
  globalThis.fetch = mockFetch as unknown as typeof fetch;

  let screen!: Renderer.ReactTestRenderer;
  try {
    await act(async () => {
      screen = Renderer.create(
        <HarnessWithCloud
          bandKey="vitro-live"
          cloud={{
            backendUrl: 'https://example.test',
            token: 'jwt-live',
            bandAddress: 'AA:BB:CC:DD:EE:09',
          }}
        />,
      );
    });
    await act(async () => controller.choose('OUTDOOR_WALK'));
    await act(async () => controller.control('START'));
    expect(startWatch).toHaveBeenCalledTimes(1);

    await act(async () => {
      DeviceEventEmitter.emit('BandEvent', {
        type: 'gpsLocation',
        latitude: 25.2,
        longitude: 51.5,
        speedMps: 1.5,
        accuracyMeters: 5,
        timestampMs: 1000,
      });
      DeviceEventEmitter.emit('BandEvent', {
        type: 'gpsLocation',
        latitude: 25.2006,
        longitude: 51.5,
        speedMps: 1.5,
        accuracyMeters: 5,
        timestampMs: 40000,
      });
      DeviceEventEmitter.emit('VeepooLiveWorkoutUpdate', {
        sportType: 'OUTDOOR_WALK',
        runState: 'RUNNING',
        durationSeconds: 45,
        steps: 85,
        calories: 5.2,
        heartRateBpm: 122,
      });
    });

    expect(controller!.session?.data.stepCount).toBe(85);
    expect(controller!.session?.data.heartRate).toBe(122);
    expect(controller!.session?.route).toHaveLength(2);
    expect((controller!.session?.gpsDistanceMeters ?? 0) > 60).toBe(true);

    await act(async () => controller.control('STOP'));
    expect(stopWatch).toHaveBeenCalled();
    const postCall = mockFetch.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith('/workouts') && init?.method === 'POST',
    );
    expect(postCall).toBeDefined();
    const body = JSON.parse(String(postCall?.[1]?.body));
    expect(body.workouts[0].steps).toBe(85);
    expect(body.workouts[0].route).toHaveLength(2);
    expect(body.workouts[0].distanceMeters).toBeGreaterThan(60);
  } finally {
    globalThis.fetch = originalFetch;
    if (screen) await act(async () => screen.unmount());
  }
});

test('START stays running even if legacy SportModelStateData includes DEVICE_FREE or an immediate VeepooLiveWorkoutUpdate arrives', async () => {
  NativeModules.Band = api;
  api.deviceCommand.mockReset().mockImplementation(async (_, options) => {
    if (options.control === 'START') {
      DeviceEventEmitter.emit('VeepooLiveWorkoutUpdate', {
        sportType: 'OUTDOOR_WALK',
        runState: 'RUNNING',
        durationSeconds: 0,
        steps: 0,
      });
      return {
        control: 'START',
        runState: 'RUNNING',
        oprateStauts: 'OPEN_SUCCESS',
        deviceStauts: 'DEVICE_FREE',
      };
    }
    return { control: options.control };
  });
  let screen!: Renderer.ReactTestRenderer;
  await act(async () => {
    screen = Renderer.create(<Harness bandKey="legacy-start" visible />);
  });
  await act(async () => controller.choose('OUTDOOR_WALK'));
  await act(async () => controller.control('START'));
  expect(controller!.session?.phase).toBe('running');
  expect(controller!.active).toBe(true);
  await act(async () => screen.unmount());
});

test('each native workout starts energy at zero and raw totals cannot restore the previous session', async () => {
  NativeModules.Band = { ...api, nativeWorkoutTelemetry: true };
  api.deviceCommand.mockReset().mockImplementation(async (_, options) => ({
    control: options.control,
    calories: 88500,
  }));
  let screen!: Renderer.ReactTestRenderer;
  try {
    await act(async () => {
      screen = Renderer.create(<Harness bandKey="energy-restart" />);
    });
    await act(async () => controller.choose('FITNESS'));
    await act(async () => controller.control('START'));
    expect(controller.session?.data.calories).toBe(0);
    await act(async () =>
      DeviceEventEmitter.emit('VeepooLiveWorkoutUpdate', {
        sportType: 'FITNESS',
        runState: 'RUNNING',
        durationSeconds: 30,
        calories: 3.5,
        heartRateBpm: 120,
        measuredAt: Date.now(),
        clockOnly: false,
      }),
    );
    await act(async () => controller.control('STOP'));
    expect(controller.session?.data.calories).toBe(3500);
    expect(controller.session?.data.avgHeartRateBpm).toBe(120);
    await act(async () => controller.control('START'));
    expect(controller.session?.data.calories).toBe(0);
    expect(controller.session?.heartTotals?.count).toBe(0);
    await act(async () =>
      DeviceEventEmitter.emit('VeepooLiveWorkoutUpdate', {
        sportType: 'FITNESS',
        runState: 'RUNNING',
        durationSeconds: 10,
        calories: 1.2,
        measuredAt: Date.now(),
        clockOnly: false,
      }),
    );
    expect(controller.session?.data.calories).toBe(1200);
  } finally {
    if (screen) await act(async () => screen.unmount());
  }
});

test('native live sampling prevents a second JS polling loop while push measurements still update', async () => {
  const originalState = AppState.currentState;
  AppState.currentState = 'active';
  NativeModules.Band = { ...api, nativeWorkoutTelemetry: true };
  api.deviceCommand.mockReset().mockImplementation(async (_, options) => ({
    control: options.control,
    stepCount: 4321,
  }));
  jest.useFakeTimers();
  let screen!: Renderer.ReactTestRenderer;
  try {
    await act(async () => {
      screen = Renderer.create(<Harness bandKey="native-live" visible />);
    });
    await act(async () => controller.choose('OUTDOOR_WALK'));
    await act(async () => controller.control('START'));
    expect(controller!.session?.data.stepCount).toBe(0);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20000);
    });
    expect(
      api.deviceCommand.mock.calls.filter(
        ([, options]) => options.control === 'READ',
      ),
    ).toHaveLength(0);
    await act(async () =>
      DeviceEventEmitter.emit('VeepooLiveWorkoutUpdate', {
        sportType: 'OUTDOOR_WALK',
        runState: 'RUNNING',
        durationSeconds: 20,
        steps: 30,
        distanceMeters: 21,
        measuredAt: Date.now(),
        clockOnly: false,
      }),
    );
    expect(controller!.session?.data.stepCount).toBe(30);
    expect(controller!.session?.data.distance).toBe(21);
    expect(controller!.session?.telemetryAt).toBe(Date.now());
    await act(async () =>
      DeviceEventEmitter.emit('BandEvent', {
        type: 'deviceFeature',
        kind: 'workout',
        data: {
          runState: 'RUNNING',
          sportType: 'FITNESS',
          stepCount: 4351,
          heartRate: 0,
        },
      }),
    );
    expect(controller!.session?.data.stepCount).toBe(30);
    expect(controller!.session?.sport).toBe('OUTDOOR_WALK');
    await act(async () => controller.control('STOP'));
    expect(controller!.session?.data.stepCount).toBe(30);
  } finally {
    if (screen) await act(async () => screen.unmount());
    jest.useRealTimers();
    AppState.currentState = originalState;
  }
});
