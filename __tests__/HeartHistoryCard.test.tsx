import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import HeartHistoryCard from '../HeartHistoryCard';
import { lightColors } from '../theme';

test('keeps individual pulse records collapsed until requested', async () => {
  let screen!: Renderer.ReactTestRenderer;
  await act(async () => {
    screen = Renderer.create(
      <HeartHistoryCard
        data={{
          points: [
            { at: 1796702400000, bpm: 68, clock: '09:15' },
            { at: 1796706000000, bpm: 72, clock: '10:15' },
          ],
          syncing: false,
          error: '',
        }}
        connected
        colors={lightColors}
        settings={() => {}}
      />,
    );
  });
  const hasPreviousTime = () =>
    screen.root.findAllByProps({ testID: 'heart-record-row-1796702400000' })
      .length > 0;
  const toggle = () =>
    screen.root.findAll(
      node =>
        typeof node.props.onPress === 'function' &&
        node.props.accessibilityState?.expanded !== undefined,
    )[0];

  expect(hasPreviousTime()).toBe(false);
  expect(toggle().props.accessibilityState.expanded).toBe(false);
  await act(async () => toggle().props.onPress());
  expect(hasPreviousTime()).toBe(true);
  expect(toggle().props.accessibilityState.expanded).toBe(true);
  await act(async () => toggle().props.onPress());
  expect(hasPreviousTime()).toBe(false);
  await act(async () => screen.unmount());
});

test('tapping and dragging selects recorded bpm and time, and releases the page scroll lock', async () => {
  let screen!: Renderer.ReactTestRenderer;
  const onScrubStateChange = jest.fn();
  const points = [
    { at: 1796702400000, bpm: 68, clock: '09:15' },
    { at: 1796702460000, bpm: 75, clock: '09:16' },
    { at: 1796703000000, bpm: 72, clock: '09:25' },
  ];
  await act(async () => {
    screen = Renderer.create(
      <HeartHistoryCard
        embedded
        data={{ points, syncing: false, error: '' }}
        connected
        colors={lightColors}
        settings={() => {}}
        onScrubStateChange={onScrubStateChange}
      />,
    );
  });
  const chart = () =>
    screen.root.findByProps({ testID: 'recorded-heart-chart' });
  const value = () => chart().props.accessibilityValue.text;
  const event = (x: number, time = 1) => ({
    nativeEvent: { locationX: x, pageX: x, pageY: 20 },
    touchHistory: {
      numberActiveTouches: 1,
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: time,
      touchBank: [
        {
          touchActive: true,
          startPageX: 8,
          startPageY: 20,
          startTimeStamp: 1,
          currentPageX: x,
          currentPageY: 20,
          currentTimeStamp: time,
          previousPageX: 8,
          previousPageY: 20,
          previousTimeStamp: time - 1,
        },
      ],
    },
  });
  await act(async () =>
    chart().props.onLayout({ nativeEvent: { layout: { width: 316 } } }),
  );
  await act(async () => {
    chart().props.onTouchStart(event(8));
    chart().props.onTouchEnd(event(8));
  });
  expect(value()).toBe('68 bpm at 09:15');
  await act(async () => chart().props.onResponderGrant(event(8)));
  expect(onScrubStateChange).toHaveBeenLastCalledWith(true);
  await act(async () => chart().props.onResponderMove(event(158, 2)));
  expect(value()).toBe('75 bpm at 09:16');
  await act(async () => chart().props.onResponderMove(event(308, 3)));
  expect(value()).toBe('72 bpm at 09:25');
  await act(async () => chart().props.onResponderRelease(event(308, 4)));
  expect(onScrubStateChange).toHaveBeenLastCalledWith(false);
  expect(value()).toBe('72 bpm at 09:25');
  await act(async () =>
    chart().props.onAccessibilityAction({
      nativeEvent: { actionName: 'decrement' },
    }),
  );
  expect(value()).toBe('75 bpm at 09:16');
  await act(async () => chart().props.onResponderGrant(event(8)));
  await act(async () => screen.unmount());
  expect(onScrubStateChange).toHaveBeenLastCalledWith(false);
});

test('renders interactive daily heart-rate graph and supports hour stepping', async () => {
  let screen!: Renderer.ReactTestRenderer;
  const now = new Date();
  const hourAt = (h: number, m = 15) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m).getTime();
  const points = [
    { at: hourAt(9, 10), bpm: 64, clock: '09:10' },
    { at: hourAt(9, 40), bpm: 72, clock: '09:40' },
    { at: hourAt(11, 20), bpm: 86, clock: '11:20' },
  ];
  await act(async () => {
    screen = Renderer.create(
      <HeartHistoryCard
        embedded
        data={{ points, syncing: false, error: '' }}
        connected
        colors={lightColors}
        settings={() => {}}
      />,
    );
  });
  const chart = () =>
    screen.root.findByProps({ testID: 'recorded-heart-chart' });
  await act(async () =>
    chart().props.onLayout({
      nativeEvent: { layout: { width: 320, height: 148 } },
    }),
  );
  expect(
    screen.root.findByProps({ testID: 'selected-heart-time' }).props.children,
  ).toBe('11:00 – 12:00');
  const prevBtn = screen.root.findByProps({ accessibilityLabel: 'Previous hour' });
  await act(async () => prevBtn.props.onPress());
  expect(
    screen.root.findByProps({ testID: 'selected-heart-time' }).props.children,
  ).toBe('09:00 – 10:00');
  await act(async () => screen.unmount());
});
