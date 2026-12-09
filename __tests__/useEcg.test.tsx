import React from 'react';
import { DeviceEventEmitter, NativeModules } from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import { useEcg } from '../useEcg';

const api = {
  addListener: jest.fn(),
  removeListeners: jest.fn(),
  deviceCommand: jest.fn(),
  cancelDeviceMeasurement: jest.fn(),
};
NativeModules.Band = api;
const run = async (action: () => Promise<void>) => action();
let controller: ReturnType<typeof useEcg>;
let screen: Renderer.ReactTestRenderer;
function Harness({
  connected = true,
  supported = true,
  executor = run,
}: {
  connected?: boolean;
  supported?: boolean;
  executor?: typeof run;
}) {
  controller = useEcg({ connected, supported, blocked: false, run: executor });
  return null;
}
beforeEach(async () => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  api.cancelDeviceMeasurement.mockResolvedValue(undefined);
  await act(async () => {
    screen = Renderer.create(<Harness />);
  });
});
afterEach(async () => {
  await act(async () => screen.unmount());
  jest.useRealTimers();
});

test('streams only the current recording and completes from actual returned samples', async () => {
  let complete!: (value: unknown) => void;
  api.deviceCommand.mockImplementation(
    () =>
      new Promise(resolve => {
        complete = resolve;
      }),
  );
  let pending!: Promise<void>;
  await act(async () => {
    pending = controller.start();
  });
  expect(api.deviceCommand).toHaveBeenCalledWith('measure', {
    kind: 'ecg',
    sessionId: 1,
  });
  await act(async () => {
    DeviceEventEmitter.emit('BandEvent', {
      type: 'ecgData',
      kind: 'ecg',
      sessionId: 99,
      samples: [100],
      heartRate: 99,
    });
  });
  expect(controller.state.data.samples).toEqual([]);
  await act(async () => {
    DeviceEventEmitter.emit('BandEvent', {
      type: 'ecgData',
      kind: 'ecg',
      sessionId: 1,
      samples: [1, 4, null, 2],
      heartRate: 72,
      progress: 40,
    });
  });
  expect(controller.state.data.heartRate).toBe(72);
  expect(controller.state.data.samples).toEqual([1, 4, null, 2]);
  await act(async () => {
    complete({
      kind: 'ecg',
      sessionId: 1,
      samples: [1, 4, 2],
      heartRate: 72,
      durationSeconds: 30,
      sampleCount: 3750,
    });
    await pending;
  });
  expect(controller.state.phase).toBe('complete');
  expect(controller.state.elapsedSeconds).toBe(30);
  expect(controller.active).toBe(false);
});

test('unsupported bands do not receive ECG commands', async () => {
  await act(async () => screen.update(<Harness supported={false} />));
  await act(async () => controller.start());
  expect(api.deviceCommand).not.toHaveBeenCalled();
  expect(controller.state.phase).toBe('idle');
});

test('a native startup failure shows an error and allows another recording', async () => {
  api.deviceCommand.mockRejectedValueOnce(
    new Error('ECG software could not load on this phone.'),
  );
  await act(async () => controller.start());
  expect(controller.state.phase).toBe('error');
  expect(controller.state.error).toContain('ECG software could not load');
  expect(controller.active).toBe(false);
  api.deviceCommand.mockResolvedValueOnce({
    kind: 'ecg',
    samples: [1, 4, 2],
    durationSeconds: 30,
  });
  await act(async () => controller.start());
  expect(controller.state.phase).toBe('complete');
});

test('a completed SDK request with no signal cannot become a successful recording', async () => {
  api.deviceCommand.mockResolvedValue({
    kind: 'ecg',
    samples: [],
    heartRate: 72,
  });
  await act(async () => controller.start());
  expect(controller.state.phase).toBe('error');
  expect(controller.state.error).toContain('No ECG signal');
  expect(controller.active).toBe(false);
});

test('a queued recording can be cancelled before any SDK measurement begins', async () => {
  let release!: () => Promise<void>;
  const executor = (action: () => Promise<void>) =>
    new Promise<void>(resolve => {
      release = async () => {
        await action();
        resolve();
      };
    });
  await act(async () => screen.update(<Harness executor={executor} />));
  let pending!: Promise<void>;
  await act(async () => {
    pending = controller.start();
  });
  expect(controller.state.phase).toBe('preparing');
  await act(async () => controller.cancel());
  await act(async () => {
    await release();
    await pending;
  });
  expect(api.deviceCommand).not.toHaveBeenCalled();
  expect(api.cancelDeviceMeasurement).not.toHaveBeenCalled();
  expect(controller.state.phase).toBe('cancelled');
});

test('stop stays locked until the band confirms it, and cancellation does not become success', async () => {
  let reject!: (error: unknown) => void;
  let stopped!: () => void;
  api.deviceCommand.mockImplementation(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  );
  api.cancelDeviceMeasurement.mockImplementation(() => {
    reject(Object.assign(new Error('Stopped'), { code: 'CANCELLED' }));
    return new Promise<void>(resolve => {
      stopped = resolve;
    });
  });
  let recording!: Promise<void>, stopping!: Promise<void>;
  await act(async () => {
    recording = controller.start();
  });
  await act(async () => {
    stopping = controller.cancel();
  });
  expect(controller.state.phase).toBe('stopping');
  await act(async () => controller.start());
  expect(api.deviceCommand).toHaveBeenCalledTimes(1);
  await act(async () => {
    stopped();
    await stopping;
    await recording;
  });
  expect(controller.state.phase).toBe('cancelled');
  expect(controller.active).toBe(false);
});

test('disconnect clears the preview and ignores a late completed recording', async () => {
  let complete!: (value: unknown) => void;
  api.deviceCommand.mockImplementation(
    () =>
      new Promise(resolve => {
        complete = resolve;
      }),
  );
  let pending!: Promise<void>;
  await act(async () => {
    pending = controller.start();
  });
  await act(async () => screen.update(<Harness connected={false} />));
  await act(async () => {
    complete({ kind: 'ecg', samples: [1, 2, 3], heartRate: 72 });
    await pending;
  });
  expect(controller.state.phase).toBe('idle');
  expect(controller.state.data.samples).toEqual([]);
  expect(api.cancelDeviceMeasurement).toHaveBeenCalledTimes(1);
});

test('an old stop acknowledgment cannot cancel a new connection’s recording', async () => {
  const completions: ((value: unknown) => void)[] = [];
  let stopped!: () => void;
  api.deviceCommand.mockImplementation(
    () =>
      new Promise(resolve => {
        completions.push(resolve);
      }),
  );
  api.cancelDeviceMeasurement.mockImplementation(
    () =>
      new Promise<void>(resolve => {
        stopped = resolve;
      }),
  );
  let oldRecording!: Promise<void>,
    stopping!: Promise<void>,
    newRecording!: Promise<void>;
  await act(async () => {
    oldRecording = controller.start();
  });
  await act(async () => {
    stopping = controller.cancel();
  });
  await act(async () => screen.update(<Harness connected={false} />));
  await act(async () => screen.update(<Harness connected />));
  await act(async () => {
    newRecording = controller.start();
  });
  await act(async () => {
    stopped();
    completions[0]({ kind: 'ecg', samples: [90, 91] });
    await stopping;
    await oldRecording;
  });
  expect(controller.state.phase).toBe('recording');
  expect(controller.state.data.samples).toEqual([]);
  await act(async () => {
    completions[1]({ kind: 'ecg', samples: [1, 4, 2], durationSeconds: 30 });
    await newRecording;
  });
  expect(controller.state.phase).toBe('complete');
  expect(controller.state.data.samples).toEqual([1, 4, 2]);
});
