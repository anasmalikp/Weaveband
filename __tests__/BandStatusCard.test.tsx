/* eslint @react-native/no-deep-imports: "off" */
import React from 'react';
import { Animated, Modal, StyleSheet, Text } from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import BandStatusCard, {
  BAND_BATTERY_GOOD,
  BAND_BATTERY_LOW,
} from '../BandStatusCard';
import { lightColors } from '../theme';
import { useFluidMotion } from '../FluidMotion';
import { combinedUploadStatus } from '../rawUploadSync';
jest.mock('../FluidMotion', () => ({
  ...jest.requireActual('../FluidMotion'),
  useFluidMotion: jest.fn(() => false),
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 390, height: 844, scale: 3, fontScale: 1 })),
}));
const dimensions =
  require('react-native/Libraries/Utilities/useWindowDimensions').default;
let screen: Renderer.ReactTestRenderer;
const props = {
  colors: lightColors,
  name: 'Evening band',
  connected: true,
  connection: 'Disconnected',
  action: 'Manage band',
  manage: jest.fn(),
  refresh: jest.fn(),
  battery: { isPercent: true, value: 80, powerMode: 0 },
  sync: { phase: 'idle' as const, message: '' },
};
const text = () =>
  screen.root
    .findAllByType(Text)
    .map(n => n.props.children)
    .flat()
    .join(' ');
function button(label: string) {
  return screen.root
    .findAll(
      n =>
        n.props.accessibilityRole === 'button' &&
        typeof n.props.onPress === 'function',
    )
    .find(
      n =>
        n.props.accessibilityLabel === label ||
        n.findAllByType(Text).some(t => t.props.children === label),
    )!;
}
const press = async (label: string) =>
  act(async () => {
    button(label).props.onPress();
  });

test('shows connection progress separately from sync and exposes retry for a failed attempt', async () => {
  const retry = jest.fn();
  await act(async () => {
    screen.update(
      <BandStatusCard
        {...props}
        connected={false}
        connection="Verifying band…"
        connecting
      />,
    );
  });
  expect(
    screen.root.findAllByProps({ testID: 'band-sync-spinner' }).length,
  ).toBeGreaterThan(0);
  await press('Band status');
  expect(text()).toContain('Verifying band…');
  expect(text()).not.toContain('Syncing');
  await act(async () => {
    screen.update(
      <BandStatusCard
        {...props}
        connected={false}
        connection="Connection failed"
        connectionError="Band verification timed out."
        retry={retry}
      />,
    );
  });
  expect(text()).toContain('Band verification timed out.');
  await press('Retry connection');
  expect(retry).toHaveBeenCalledTimes(1);
});
const ring = () =>
  screen.root.findAllByProps({ testID: 'band-status-ring' })[0];

test('completed band transfer shows upload independently and Retry upload invokes only its handler', async () => {
  const retryUpload = jest.fn();
  await act(async () => {
    screen.update(
      <BandStatusCard
        {...props}
        sync={{ phase: 'success', message: 'Band synced', progress: 100 }}
        upload={combinedUploadStatus(
          { state: 'offline', pending: 1, message: 'Upload pending' },
          { state: 'idle', pending: 0, message: '' },
        )}
        retryUpload={retryUpload}
      />,
    );
  });
  expect(ring().props.progress).toBe(0.8);
  expect(
    screen.root.findAllByProps({ testID: 'band-sync-spinner' }),
  ).toHaveLength(0);
  await press('Band status');
  expect(text()).toContain('Band sync · ');
  expect(text()).toContain('Complete');
  expect(text()).toContain('Upload pending');
  await press('Retry upload');
  expect(retryUpload).toHaveBeenCalledTimes(1);
  expect(props.refresh).not.toHaveBeenCalled();
});

test('upload errors retain the HTTP reason and label record and batch counts separately', async () => {
  await act(async () => {
    screen.update(
      <BandStatusCard
        {...props}
        upload={combinedUploadStatus(
          { state: 'idle', pending: 1, message: 'Upload queued' },
          {
            state: 'error',
            pending: 8865,
            message:
              'Wellness sync needs attention (422). Invalid recording time. Saved records remain queued.',
          },
        )}
      />,
    );
  });
  await press('Band status');
  expect(text()).toContain('8,865');
  expect(text()).toContain('wellness records pending');
  expect(text()).toContain('history');
  expect(text()).toContain('batch');
  expect(text()).toContain('(422). Invalid recording time.');
  expect(text()).not.toContain('8866');
});
beforeEach(async () => {
  jest.clearAllMocks();
  (useFluidMotion as jest.Mock).mockReturnValue(false);
  dimensions.mockReturnValue({
    width: 390,
    height: 844,
    scale: 3,
    fontScale: 1,
  });
  await act(async () => {
    screen = Renderer.create(<BandStatusCard {...props} />);
  });
});
afterEach(async () => {
  await act(async () => screen.unmount());
});

test('details stay collapsed until tapped and manage closes the floating panel', async () => {
  expect(text()).not.toContain('Manage band');
  expect(button('Band status').props.accessibilityState.expanded).toBe(false);
  await press('Band status');
  expect(text()).toContain('Evening band');
  expect(text()).toContain('80%');
  expect(text()).toContain('Manage band');
  expect(button('Band status').props.accessibilityState.expanded).toBe(true);
  expect(props.refresh).not.toHaveBeenCalled();
  await press('Manage band');
  expect(props.manage).toHaveBeenCalledTimes(1);
  expect(
    screen.root.findAllByProps({ testID: 'band-floating-panel' }),
  ).toHaveLength(0);
});

test.each([0, 20, 21, 100])(
  'battery %s uses the precise requested red/green threshold, even when charging',
  async value => {
    await act(async () =>
      screen.update(
        <BandStatusCard
          {...props}
          battery={{ isPercent: true, value, powerMode: 1 }}
        />,
      ),
    );
    expect(ring().props.progress).toBe(value / 100);
    expect(ring().props.ringColor).toBe(
      value <= 20 ? BAND_BATTERY_LOW : BAND_BATTERY_GOOD,
    );
  },
);

test('sync uses a spinning outer arc and real progress, then returns to the battery ring', async () => {
  await act(async () =>
    screen.update(
      <BandStatusCard
        {...props}
        sync={{
          phase: 'syncing',
          progress: 54,
          message: 'Reading sleep history',
        }}
      />,
    ),
  );
  expect(ring().props.progress).toBe(0.54);
  expect(ring().props.ringColor).toBe(lightColors.accent);
  expect(
    screen.root.findAllByProps({ testID: 'band-sync-spinner' }).length,
  ).toBeGreaterThan(0);
  const bar = screen.root.findAll(
    n => n.props.accessibilityRole === 'progressbar',
  )[0];
  expect(bar.props.accessibilityValue.now).toBe(54);
  await press('Band status');
  expect(text()).toContain('Reading sleep history');
  await act(async () =>
    screen.update(
      <BandStatusCard
        {...props}
        sync={{ phase: 'success', progress: 100, message: 'Done' }}
      />,
    ),
  );
  expect(ring().props.progress).toBe(0.8);
  expect(ring().props.ringColor).toBe(BAND_BATTERY_GOOD);
  expect(
    screen.root.findAllByProps({ testID: 'band-sync-spinner' }),
  ).toHaveLength(0);
});

test('unknown progress and invalid or discrete battery levels do not invent percentages', async () => {
  await act(async () =>
    screen.update(
      <BandStatusCard
        {...props}
        sync={{ phase: 'syncing', message: 'Syncing' }}
      />,
    ),
  );
  const bar = screen.root.findAll(
    n => n.props.accessibilityRole === 'progressbar',
  )[0];
  expect(bar.props.accessibilityValue).toBeUndefined();
  expect(
    screen.root.findAllByProps({ testID: 'band-sync-percent' }),
  ).toHaveLength(0);
  for (const value of [-1, 101, NaN]) {
    await act(async () =>
      screen.update(
        <BandStatusCard
          {...props}
          battery={{ isPercent: true, value, powerMode: 0 }}
        />,
      ),
    );
    expect(ring().props.ringColor).toBe(lightColors.inactive);
    expect(ring().props.progress).toBe(0);
  }
  await act(async () =>
    screen.update(
      <BandStatusCard
        {...props}
        battery={{ isPercent: false, value: 3, powerMode: 0 }}
      />,
    ),
  );
  await press('Band status');
  expect(text()).toContain('Level 3');
  expect(
    screen.root.findAllByProps({ testID: 'band-battery-percent' }),
  ).toHaveLength(0);
});

test('disconnected bands have a neutral ring and no stale activity report', async () => {
  await act(async () =>
    screen.update(
      <BandStatusCard
        {...props}
        connected={false}
        report={{ connected: true, activityLabel: 'Old ECG report' }}
      />,
    ),
  );
  expect(ring().props.ringColor).toBe(lightColors.inactive);
  expect(ring().props.progress).toBe(0);
  await press('Band status');
  expect(text()).toContain('Last battery');
  expect(text()).not.toContain('Old ECG report');
  expect(button('Sync band now').props.disabled).toBe(true);
});

test('the panel fits compact landscape, dismisses on Back, and refreshes only by an explicit tap', async () => {
  dimensions.mockReturnValue({
    width: 320,
    height: 260,
    scale: 2,
    fontScale: 1.6,
  });
  await act(async () => screen.update(<BandStatusCard {...props} />));
  await press('Band status');
  const panel = screen.root.findAllByProps({
    testID: 'band-floating-panel',
  })[0];
  const style = StyleSheet.flatten(panel.props.style);
  expect(style.left).toBeGreaterThanOrEqual(12);
  expect(style.left + style.width).toBeLessThanOrEqual(320 - 12);
  expect(style.top + style.maxHeight).toBeLessThanOrEqual(260 - 16);
  await press('Sync band now');
  expect(props.refresh).toHaveBeenCalledTimes(1);
  await act(async () => screen.root.findByType(Modal).props.onRequestClose());
  expect(
    screen.root.findAllByProps({ testID: 'band-floating-panel' }),
  ).toHaveLength(0);
});

test('active measurements and workouts disable manual sync without blocking manage controls', async () => {
  await act(async () =>
    screen.update(<BandStatusCard {...props} workout="Fitness · Recording" />),
  );
  await press('Band status');
  expect(button('Sync band now').props.disabled).toBe(true);
  expect(button('Manage band')).toBeDefined();
});

test('sync animation stops when motion is disabled or the app becomes inactive', async () => {
  const loop = { start: jest.fn(), stop: jest.fn(), reset: jest.fn() };
  const spy = jest
    .spyOn(Animated, 'loop')
    .mockReturnValue(loop as ReturnType<typeof Animated.loop>);
  try {
    (useFluidMotion as jest.Mock).mockReturnValue(true);
    await act(async () =>
      screen.update(
        <BandStatusCard
          {...props}
          sync={{ phase: 'syncing', progress: 10, message: '' }}
        />,
      ),
    );
    expect(loop.start).toHaveBeenCalledTimes(1);
    (useFluidMotion as jest.Mock).mockReturnValue(false);
    await act(async () =>
      screen.update(
        <BandStatusCard
          {...props}
          sync={{ phase: 'syncing', progress: 20, message: '' }}
        />,
      ),
    );
    expect(loop.stop).toHaveBeenCalledTimes(1);
    expect(loop.start).toHaveBeenCalledTimes(1);
  } finally {
    spy.mockRestore();
  }
});

test('a sync error stays compact until the panel is opened', async () => {
  await act(async () =>
    screen.update(
      <BandStatusCard
        {...props}
        sync={{ phase: 'error', message: 'Sleep sync timed out' }}
      />,
    ),
  );
  expect(text()).not.toContain('Sleep sync timed out');
  expect(
    screen.root.findAllByProps({ testID: 'band-sync-error-dot' }).length,
  ).toBeGreaterThan(0);
  await press('Band status');
  expect(text()).toContain('Sleep sync timed out');
});

test('a narrow split-screen panel remains within the window', async () => {
  dimensions.mockReturnValue({
    width: 200,
    height: 220,
    scale: 2,
    fontScale: 1.6,
  });
  await act(async () => screen.update(<BandStatusCard {...props} />));
  await press('Band status');
  const style = StyleSheet.flatten(
    screen.root.findAllByProps({ testID: 'band-floating-panel' })[0].props
      .style,
  );
  expect(style.left + style.width).toBeLessThanOrEqual(188);
  expect(style.top + style.maxHeight).toBeLessThanOrEqual(204);
});
