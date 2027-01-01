import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import HeartHistoryCard from '../HeartHistoryCard';
import { lightColors } from '../theme';

function todayAt(hour: number, minute: number) {
  const now = new Date();
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    hour,
    minute,
  ).getTime();
}

test('shows hourly summaries without exposing an individual-record list', async () => {
  let screen!: Renderer.ReactTestRenderer;
  await act(async () => {
    screen = Renderer.create(
      <HeartHistoryCard
        data={{
          points: [
            { at: todayAt(9, 15), bpm: 68, clock: '09:15' },
            { at: todayAt(10, 15), bpm: 72, clock: '10:15' },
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
  expect(
    screen.root.findAllByProps({
      testID: `heart-record-row-${todayAt(9, 15)}`,
    }),
  ).toHaveLength(0);
  expect(
    screen.root.findByProps({ testID: 'selected-heart-time' }).props.children,
  ).toBe('10:00 – 11:00');
  expect(
    screen.root.findByProps({ testID: 'recorded-heart-chart' }).props
      .accessibilityValue.text,
  ).toBe('72 bpm average, range 72 to 72, 10:00 – 11:00');
  await act(async () => screen.unmount());
});

test('tapping and dragging selects hourly readings and releases the page scroll lock', async () => {
  let screen!: Renderer.ReactTestRenderer;
  const onScrubStateChange = jest.fn();
  const points = [
    { at: todayAt(9, 15), bpm: 68, clock: '09:15' },
    { at: todayAt(10, 16), bpm: 75, clock: '10:16' },
    { at: todayAt(11, 25), bpm: 72, clock: '11:25' },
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
  const xForHour = (hour: number) =>
    8 +
    300 *
      ((todayAt(hour, 30) - todayAt(0, 0)) / (todayAt(24, 0) - todayAt(0, 0)));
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
  expect(value()).toBe('68 bpm average, range 68 to 68, 09:00 – 10:00');
  await act(async () => chart().props.onResponderGrant(event(8)));
  expect(onScrubStateChange).toHaveBeenLastCalledWith(true);
  await act(async () => chart().props.onResponderMove(event(xForHour(10), 2)));
  expect(value()).toBe('75 bpm average, range 75 to 75, 10:00 – 11:00');
  await act(async () => chart().props.onResponderMove(event(xForHour(11), 3)));
  expect(value()).toBe('72 bpm average, range 72 to 72, 11:00 – 12:00');
  await act(async () =>
    chart().props.onResponderRelease(event(xForHour(11), 4)),
  );
  expect(onScrubStateChange).toHaveBeenLastCalledWith(false);
  expect(value()).toBe('72 bpm average, range 72 to 72, 11:00 – 12:00');
  await act(async () =>
    chart().props.onAccessibilityAction({
      nativeEvent: { actionName: 'decrement' },
    }),
  );
  expect(value()).toBe('75 bpm average, range 75 to 75, 10:00 – 11:00');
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
  const prevBtn = screen.root.findByProps({
    accessibilityLabel: 'Previous hour',
  });
  await act(async () => prevBtn.props.onPress());
  expect(
    screen.root.findByProps({ testID: 'selected-heart-time' }).props.children,
  ).toBe('09:00 – 10:00');
  await act(async () => screen.unmount());
});
