import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import WorkoutActivityPanel from '../WorkoutActivityPanel';
import { lightColors } from '../theme';
import { applyWorkoutReport, type SportKey } from '../workouts';

async function render(sport: SportKey) {
  const now = 60000;
  const session = applyWorkoutReport(
    undefined,
    {
      runState: 'RUNNING',
      sportDuration: 60,
      distance: 150,
      speed: 9000,
      heartRate: 120,
      calories: 12500,
      stepCount: 100,
    },
    sport,
    now,
  )!;
  let screen!: Renderer.ReactTestRenderer;
  await act(async () => {
    screen = Renderer.create(
      <WorkoutActivityPanel
        sport={sport}
        session={session}
        now={now}
        colors={lightColors}
      />,
    );
  });
  return { screen, text: JSON.stringify(screen.toJSON()) };
}

test('cycling shows ride speed and distance without walking steps or cadence', async () => {
  const view = await render('OUTDOOR_RIDING');
  expect(view.text).toContain('Speed');
  expect(view.text).toContain('9.0');
  expect(view.text).toContain('km/h');
  expect(view.text).not.toContain('Cadence');
  expect(view.text).not.toContain('Steps');
  await act(async () => view.screen.unmount());
});

test('yoga and fitness present practice and strength metrics without travel metrics', async () => {
  for (const sport of [
    'YOGA',
    'FITNESS',
    'WEIGHTLIFTING',
    'Pilates',
    'ROWING_MACHINE',
    'BASKETBALL',
    'BADMINTON',
  ] as const) {
    const view = await render(sport);
    expect(view.text).toContain('Heart rate');
    expect(view.text).toContain('Duration');
    expect(view.text).toContain('Energy burned');
    expect(view.text).not.toContain('"Steps"');
    expect(view.text).not.toContain('Recent peak');
    expect(view.text).not.toContain('"Distance"');
    expect(view.text).not.toContain('"Speed"');
    await act(async () => view.screen.unmount());
  }
});

test('walking, outdoor running, treadmill running and hiking have their own measurement layouts', async () => {
  const layouts = [
    'OUTDOOR_WALK',
    'OUTDOOR_RUNNING',
    'INDOOR_RUNNING',
    'HIKE',
  ] as const;
  for (const sport of layouts) {
    const view = await render(sport);
    expect(view.text).toContain('Distance');
    expect(view.text).toContain('km/h');
    expect(view.text).not.toContain('min/km');
    await act(async () => view.screen.unmount());
  }
});

test('a running clock without sensor measurements is labelled as waiting', async () => {
  const session = applyWorkoutReport(
    undefined,
    { control: 'START' },
    'OUTDOOR_WALK',
    1000,
    'START',
  )!;
  let screen!: Renderer.ReactTestRenderer;
  await act(async () => {
    screen = Renderer.create(
      <WorkoutActivityPanel
        sport="OUTDOOR_WALK"
        session={session}
        now={61000}
        colors={lightColors}
      />,
    );
  });
  const text = JSON.stringify(screen.toJSON());
  expect(text).toContain('Waiting for band readings');
  expect(text).not.toContain('Receiving band measurements');
  expect(text).toContain('00:01:00');
  await act(async () => screen.unmount());
});

test('completed fitness displays the recorded average even when Stop contains zero pulse', async () => {
  const first = applyWorkoutReport(
    undefined,
    { control: 'START', sportDuration: 1, heartRate: 100 },
    'FITNESS',
    1000,
    'START',
  )!;
  const second = applyWorkoutReport(
    first,
    { sportDuration: 2, heartRate: 140 },
    'FITNESS',
    2000,
  )!;
  const done = applyWorkoutReport(
    second,
    { heartRate: 0, sportDuration: 3 },
    'FITNESS',
    3000,
    'STOP',
  )!;
  let screen!: Renderer.ReactTestRenderer;
  await act(async () => {
    screen = Renderer.create(
      <WorkoutActivityPanel
        sport="FITNESS"
        session={done}
        now={60000}
        colors={lightColors}
      />,
    );
  });
  const text = JSON.stringify(screen.toJSON());
  expect(text).toContain('Average heart rate');
  expect(text).toContain('120');
  expect(text).not.toContain('Last heart rate');
  expect(text).not.toContain('Waiting for heart rate');
  await act(async () => screen.unmount());
});
