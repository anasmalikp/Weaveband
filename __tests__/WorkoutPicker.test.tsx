import React from 'react';
import {
  DeviceEventEmitter,
  NativeModules,
  Text,
  TextInput,
} from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import WorkoutsScreen from '../WorkoutsScreen';
import { useWorkouts, type WorkoutController } from '../useWorkouts';
import { lightColors } from '../theme';
import type { Capabilities } from '../health';

const stored = new Map<string, string[]>();
const api = {
  addListener: jest.fn(),
  removeListeners: jest.fn(),
  nativeWorkoutTelemetry: true,
  deviceCommand: jest.fn(),
  getWorkoutFavourites: jest.fn(),
  saveWorkoutFavourites: jest.fn(),
};
const caps: Capabilities = {
  workouts: true,
  legacyWorkoutControl: true,
  multipleSportModes: true,
};
const run = async (action: () => Promise<void>) => action();
let controller: WorkoutController;
let screen: Renderer.ReactTestRenderer;
function Harness({
  scope = 'owner/band-a',
  capabilities = caps,
}: {
  scope?: string;
  capabilities?: Capabilities;
}) {
  controller = useWorkouts({
    bandKey: scope,
    caps: capabilities,
    connected: true,
    disabled: false,
    run,
  });
  return (
    <WorkoutsScreen
      controller={controller}
      colors={lightColors}
      connected
      disabled={false}
    />
  );
}
function button(label: string) {
  const node = screen.root
    .findAll(
      n =>
        n.props.accessibilityRole === 'button' &&
        typeof n.props.onPress === 'function',
    )
    .find(
      n =>
        n.props.accessibilityLabel === label ||
        n
          .findAllByType(Text)
          .some(t => [t.props.children].flat().join('') === label),
    );
  if (!node) throw new Error('Missing button: ' + label);
  return node;
}
const press = async (label: string) =>
  act(async () => {
    await button(label).props.onPress();
  });
const search = async (value: string) =>
  act(async () => {
    screen.root.findByType(TextInput).props.onChangeText(value);
  });
const text = () => JSON.stringify(screen.toJSON());
beforeEach(async () => {
  stored.clear();
  NativeModules.Band = api;
  api.deviceCommand
    .mockReset()
    .mockImplementation(async (_, options) => ({
      control: options.control,
      sportType: options.sport,
    }));
  api.getWorkoutFavourites
    .mockReset()
    .mockImplementation(async scope => stored.get(scope) ?? []);
  api.saveWorkoutFavourites
    .mockReset()
    .mockImplementation(async (scope, values) => {
      stored.set(scope, values);
    });
  await act(async () => {
    screen = Renderer.create(<Harness />);
  });
});
afterEach(async () => {
  await act(async () => screen.unmount());
});

test('search, category filters and favourite stars stay local and survive remount', async () => {
  await search('WEIGHTLIFTING');
  expect(button('Open weightlifting')).toBeDefined();
  await press('Filter workouts: Strength');
  await press('Add weightlifting to favourites');
  expect(controller.selected).toBeUndefined();
  expect(api.deviceCommand).not.toHaveBeenCalled();
  expect(api.saveWorkoutFavourites).toHaveBeenLastCalledWith('owner/band-a', [
    'WEIGHTLIFTING',
  ]);
  await press('Filter workouts: Favourites');
  expect(button('Open weightlifting')).toBeDefined();
  await act(async () => screen.unmount());
  await act(async () => {
    screen = Renderer.create(<Harness />);
  });
  expect(controller.favourites).toEqual(['WEIGHTLIFTING']);
  expect(button('Remove weightlifting from favourites')).toBeDefined();
});

test('categories, empty search and pagination do not poll the band', async () => {
  expect(text()).toContain('161');
  expect(button('Show more workouts')).toBeDefined();
  await press('Filter workouts: Mind & body');
  expect(button('Open pilates')).toBeDefined();
  expect(button('Open yoga')).toBeDefined();
  await search('no matching workout');
  expect(text()).toContain('No workouts found');
  await press('Clear workout search');
  expect(button('Open pilates')).toBeDefined();
  expect(api.deviceCommand).not.toHaveBeenCalled();
});

test('new strength workouts send their exact SDK key and show only relevant live readings', async () => {
  await search('weightlifting');
  await press('Open weightlifting');
  await press('Start workout');
  expect(api.deviceCommand).toHaveBeenLastCalledWith('workout', {
    sport: 'WEIGHTLIFTING',
    control: 'START',
  });
  await act(async () =>
    DeviceEventEmitter.emit('VeepooLiveWorkoutUpdate', {
      sportType: 'WEIGHTLIFTING',
      runState: 'RUNNING',
      durationSeconds: 40,
      heartRateBpm: 122,
      calories: 3.5,
      steps: 9000,
      distanceMeters: 800,
      measuredAt: Date.now(),
      heartMeasuredAt: Date.now(),
      clockOnly: false,
    }),
  );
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
  expect(text()).toContain('122');
  await press('Finish workout');
  await press('End workout');
  expect(text()).toContain('Average heart rate');
  expect(text()).toContain('122');
});

test('a rejected new activity does not invent a running session', async () => {
  await search('pilates');
  await press('Open pilates');
  api.deviceCommand.mockRejectedValueOnce(
    new Error('This activity was rejected by the band.'),
  );
  await press('Start workout');
  expect(controller.active).toBe(false);
  expect(text()).toContain('This activity was rejected by the band.');
  expect(api.deviceCommand).toHaveBeenCalledTimes(1);
});

test('generic-only bands show only Fitness', async () => {
  await act(async () =>
    screen.update(
      <Harness
        capabilities={{ legacyWorkoutControl: true, multipleSportModes: false }}
      />,
    ),
  );
  expect(controller.availableActivities.map(a => a.key)).toEqual(['FITNESS']);
  expect(button('Open fitness')).toBeDefined();
  expect(text()).not.toContain('Open swimming');
});

test('a late favourites load from another account/band cannot replace the current scope', async () => {
  let resolvePrevious!: (value: string[]) => void;
  api.getWorkoutFavourites.mockImplementation(scope =>
    scope === 'previous'
      ? new Promise(resolve => {
          resolvePrevious = resolve;
        })
      : Promise.resolve(['Pilates']),
  );
  await act(async () => screen.update(<Harness scope="previous" />));
  await act(async () => screen.update(<Harness scope="current" />));
  await act(async () => resolvePrevious(['FITNESS']));
  expect(controller.favourites).toEqual(['Pilates']);
  await press('Filter workouts: Favourites');
  expect(button('Open pilates')).toBeDefined();
});
