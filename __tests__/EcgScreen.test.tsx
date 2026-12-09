import React from 'react';
import { AccessibilityInfo, AppState, type AppStateStatus } from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import EcgScreen from '../EcgScreen';
import { emptyEcgState } from '../ecg';
import { darkColors } from '../theme';

test('does not simulate a signal or enable recording on unsupported hardware', async () => {
  let screen!: Renderer.ReactTestRenderer;
  const start = jest.fn();
  await act(async () => {
    screen = Renderer.create(
      <EcgScreen
        colors={darkColors}
        connected
        supported={false}
        multiLead={false}
        checking={false}
        blocked={false}
        state={emptyEcgState()}
        start={start}
        cancel={() => {}}
      />,
    );
  });
  const waveform = screen.root.findByProps({ testID: 'ecg-waveform' });
  expect(waveform.props.data.samples).toEqual([]);
  expect(waveform.props.playing).toBe(false);
  const button = screen.root.findAll(
    node =>
      node.props.accessibilityLabel === 'Start ECG recording' &&
      typeof node.props.onPress === 'function',
  )[0];
  expect(button.props.disabled).toBe(true);
  await act(async () => screen.unmount());
});

test('renders actual samples with a gap and keeps Stop available while recording', async () => {
  let screen!: Renderer.ReactTestRenderer;
  const state = emptyEcgState();
  state.phase = 'recording';
  state.data.samples = [0, 10, null, -5, 4];
  const cancel = jest.fn();
  await act(async () => {
    screen = Renderer.create(
      <EcgScreen
        colors={darkColors}
        connected
        supported
        multiLead={false}
        checking={false}
        blocked
        state={state}
        start={() => {}}
        cancel={cancel}
      />,
    );
  });
  const waveform = screen.root.findByProps({ testID: 'ecg-waveform' });
  expect(waveform.props.data.samples).toEqual([0, 10, null, -5, 4]);
  expect(waveform.props.live).toBe(true);
  const button = screen.root.findAll(
    node =>
      node.props.accessibilityLabel === 'Stop ECG recording' &&
      typeof node.props.onPress === 'function',
  )[0];
  expect(button.props.disabled).toBe(false);
  await act(async () => button.props.onPress());
  expect(cancel).toHaveBeenCalledTimes(1);
  await act(async () => screen.unmount());
});

test('native playback pauses in the background and completed recordings stay still', async () => {
  const motion = jest
    .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
    .mockResolvedValue(false);
  let onAppState!: (state: AppStateStatus) => void;
  const remove = jest.fn();
  const app = jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_, callback) => {
      onAppState = callback;
      return { remove };
    });
  const state = emptyEcgState();
  state.phase = 'recording';
  state.data.samples = [1, 3, null, 2];
  let screen!: Renderer.ReactTestRenderer;
  const render = () => (
    <EcgScreen
      colors={darkColors}
      connected
      supported
      multiLead={false}
      checking={false}
      blocked
      state={state}
      start={() => {}}
      cancel={() => {}}
    />
  );
  try {
    await act(async () => {
      screen = Renderer.create(render());
    });
    expect(
      screen.root.findByProps({ testID: 'ecg-waveform' }).props.playing,
    ).toBe(true);
    await act(async () => onAppState('background'));
    expect(
      screen.root.findByProps({ testID: 'ecg-waveform' }).props.playing,
    ).toBe(false);
    await act(async () => {
      onAppState('active');
      state.phase = 'complete';
      screen.update(render());
    });
    const waveform = screen.root.findByProps({ testID: 'ecg-waveform' });
    expect(waveform.props.live).toBe(false);
    expect(waveform.props.playing).toBe(false);
  } finally {
    await act(async () => screen.unmount());
    expect(remove).toHaveBeenCalled();
    motion.mockRestore();
    app.mockRestore();
  }
});
