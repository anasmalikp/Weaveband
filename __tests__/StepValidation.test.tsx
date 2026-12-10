import React from 'react';
import { Text, TextInput } from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import StepValidation from '../StepValidation';
import { lightColors } from '../theme';
const at = new Date(2026, 11, 10, 10).getTime();
let screen: Renderer.ReactTestRenderer;
let read: jest.Mock, load: jest.Mock, save: jest.Mock;
const props = () => ({
  address: 'a',
  connected: true,
  connectionId: 0,
  disabled: false,
  scale: 0.85,
  colors: lightColors,
  read,
  load,
  save,
});
const text = () =>
  screen.root
    .findAllByType(Text)
    .map(n => n.props.children)
    .flat()
    .join(' ');
const press = async (label: string) => {
  await act(async () => {
    await screen.root
      .findAll(n => n.props.accessibilityLabel === label && n.props.onPress)[0]
      .props.onPress();
  });
};
beforeEach(async () => {
  read = jest
    .fn()
    .mockResolvedValueOnce({
      steps: 1000,
      recordedAt: at,
      address: 'a',
      firmware: '1',
    })
    .mockResolvedValue({
      steps: 1400,
      recordedAt: at + 120000,
      address: 'a',
      firmware: '1',
    });
  load = jest.fn().mockResolvedValue([]);
  save = jest.fn().mockResolvedValue(undefined);
  await act(async () => {
    screen = Renderer.create(<StepValidation {...props()} />);
  });
});
afterEach(async () => {
  await act(async () => screen.unmount());
});
it('reads fresh endpoints and saves an interval without applying calibration', async () => {
  await press('Start step test');
  await act(async () =>
    screen.root.findAllByType(TextInput)[1].props.onChangeText('400'),
  );
  await press('Finish and save test');
  expect(read).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenCalledWith('a', [
    expect.objectContaining({ actual: 200, bandDelta: 400, scale: 0.85 }),
  ]);
  expect(text()).toContain('Test saved');
  expect(text()).toContain('firmware');
});
it('keeps baseline and manual count after a save failure', async () => {
  save.mockRejectedValue(new Error('Disk full'));
  await press('Start step test');
  await press('Finish and save test');
  expect(text()).toContain('Disk full');
  expect(text()).toContain('Starting raw total:');
  expect(screen.root.findAllByType(TextInput)[0].props.value).toBe('200');
});
it('rejects invalid input without reading an endpoint', async () => {
  await press('Start step test');
  await act(async () =>
    screen.root.findAllByType(TextInput)[0].props.onChangeText('abc'),
  );
  await press('Finish and save test');
  expect(read).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
});
it('cancels an interval when the connection changes', async () => {
  await press('Start step test');
  await act(async () =>
    screen.update(
      <StepValidation {...props()} connected={false} connectionId={1} />,
    ),
  );
  expect(text()).toContain('unfinished test was cancelled');
  expect(save).not.toHaveBeenCalled();
});
it('rejects a counter reset and preserves the interval for cancellation', async () => {
  await press('Start step test');
  read.mockResolvedValue({ steps: 2, recordedAt: at + 120000 });
  await press('Finish and save test');
  expect(text()).toContain('counter reset');
  expect(save).not.toHaveBeenCalled();
});
it('does not accept a late start response after disconnection', async () => {
  let finish: (value: unknown) => void = () => {};
  read.mockReset().mockImplementation(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  await press('Start step test');
  await act(async () =>
    screen.update(
      <StepValidation {...props()} connected={false} connectionId={1} />,
    ),
  );
  await act(async () => finish({ steps: 1000, recordedAt: at }));
  expect(text()).not.toContain('Starting raw total:');
  expect(save).not.toHaveBeenCalled();
});
