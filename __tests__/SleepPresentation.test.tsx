import React from 'react';
import { Text } from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import SleepPresentation from '../SleepPresentation';
import { darkColors } from '../theme';
import type { SleepReport } from '../sleep';

const today = new Date();
const todayKey = `${today.getFullYear()}-${String(
  today.getMonth() + 1,
).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

const report: SleepReport = {
  days: 7,
  truncated: false,
  records: [
    {
      id: 'night',
      date: todayKey,
      dayOffset: 0,
      start: '23:00',
      end: '07:00',
      totalMinutes: 470,
      deepMinutes: 100,
      lightMinutes: 300,
      wakeCount: 1,
      quality: 4,
      stageLine: '40001111222211110004',
      stageSeconds: 60,
    },
  ],
};

test('switches between real stage data and period history without showing a fabricated timeline', async () => {
  let screen!: Renderer.ReactTestRenderer;
  await act(async () => {
    screen = Renderer.create(
      <SleepPresentation report={report} connected colors={darkColors} />,
    );
  });
  expect(
    screen.root.findAllByProps({ testID: 'sleep-stage-deep' }).length,
  ).toBeGreaterThan(0);
  expect(
    screen.root.findAllByProps({ testID: 'sleep-stage-rem' }).length,
  ).toBeGreaterThan(0);
  await act(async () =>
    screen.root
      .findAll(
        node =>
          node.props.accessibilityLabel === 'Sleep week' &&
          typeof node.props.onPress === 'function',
      )[0]
      .props.onPress(),
  );
  expect(
    screen.root.findAllByProps({ testID: 'sleep-stage-timeline' }),
  ).toHaveLength(0);
  expect(
    screen.root.findAllByProps({ testID: 'sleep-period-chart' }).length,
  ).toBeGreaterThan(0);
  await act(async () =>
    screen.update(<SleepPresentation connected={false} colors={darkColors} />),
  );
  expect(
    screen.root
      .findAllByType(Text)
      .map(node => node.props.children)
      .flat()
      .join(' '),
  ).toContain('Connect your band');
  await act(async () =>
    screen.root
      .findAll(
        node =>
          node.props.accessibilityLabel === 'Sleep day' &&
          typeof node.props.onPress === 'function',
      )[0]
      .props.onPress(),
  );
  expect(
    screen.root.findAllByProps({ testID: 'sleep-stage-deep' }),
  ).toHaveLength(0);
  await act(async () => screen.unmount());
});
