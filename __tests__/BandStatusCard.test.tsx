import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import BandStatusCard from '../BandStatusCard';
import { lightColors } from '../theme';

test('band status presents real progress, a reported activity, and an honest unknown state', async () => {
  let screen!: Renderer.ReactTestRenderer;
  const props = {
    colors: lightColors,
    name: 'Evening band',
    connected: true,
    connection: 'Band connected',
    action: 'Manage band',
    manage: jest.fn(),
  };
  await act(async () => {
    screen = Renderer.create(
      <BandStatusCard
        {...props}
        sync={{
          phase: 'syncing',
          progress: 54,
          message: 'Reading sleep history',
        }}
      />,
    );
  });
  const bar = screen.root.findAll(
    n =>
      n.props.accessibilityRole === 'progressbar' && typeof n.type === 'string',
  )[0];
  expect(bar.props.accessibilityValue.now).toBe(54);
  expect(JSON.stringify(screen.toJSON())).toContain(
    'No live sensor activity reported yet',
  );
  await act(async () => {
    screen.update(
      <BandStatusCard
        {...props}
        report={{
          connected: true,
          activityLabel: 'ECG signal reported by band',
          activityAt: Date.now(),
        }}
        sync={{
          phase: 'success',
          progress: 100,
          message: 'Your band is up to date.',
        }}
      />,
    );
  });
  expect(JSON.stringify(screen.toJSON())).toContain(
    'ECG signal reported by band',
  );
  expect(
    screen.root.findAll(n => n.props.accessibilityRole === 'progressbar'),
  ).toHaveLength(0);
  await act(async () => {
    screen.update(
      <BandStatusCard
        {...props}
        connected={false}
        report={{
          connected: true,
          activityLabel: 'ECG signal reported by band',
        }}
        sync={{ phase: 'idle', message: '' }}
      />,
    );
  });
  expect(JSON.stringify(screen.toJSON())).not.toContain(
    'ECG signal reported by band',
  );
  await act(async () => screen.unmount());
});
