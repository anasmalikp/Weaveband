import React from 'react';
import { Text } from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import WorkoutRoute from '../WorkoutRoute';
import { lightColors } from '../theme';

test('route controls are disabled for non-GPS and missing routes, enabled only for recorded coordinates', async () => {
  let screen!: Renderer.ReactTestRenderer;
  const render = (record: Record<string, unknown>, supported?: boolean) => (
    <WorkoutRoute record={record} supported={supported} colors={lightColors} />
  );
  const button = () =>
    screen.root.findAll(
      node =>
        node.props.accessibilityLabel === 'View GPS route' &&
        node.props.accessibilityRole === 'button',
    )[0];
  const text = () =>
    screen.root
      .findAllByType(Text)
      .map(node => node.props.children)
      .flat()
      .join(' ');
  await act(async () => {
    screen = Renderer.create(render({ gpsFormat: false }, false));
  });
  expect(button().props.disabled).toBe(true);
  expect(text()).toContain('not supported');
  await act(async () =>
    screen.update(render({ gpsFormat: true, hasGpsInfo: false }, true)),
  );
  expect(button().props.disabled).toBe(true);
  expect(text()).toContain('No route coordinates');
  await act(async () =>
    screen.update(
      render(
        {
          gpsFormat: true,
          route: [
            { latitude: 25.2, longitude: 51.5, minute: 0, index: 0 },
            { latitude: 25.21, longitude: 51.51, minute: 0, index: 1 },
          ],
        },
        true,
      ),
    ),
  );
  expect(button().props.disabled).toBe(false);
  await act(async () => button().props.onPress());
  expect(text()).toContain('25.200000, 51.500000');
  expect(text()).toContain('25.210000, 51.510000');
  await act(async () => screen.unmount());
});
