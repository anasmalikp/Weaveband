import React from 'react';
import { AccessibilityInfo, Animated, Text } from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import { FitnessTile, GoalRing } from '../UiGraphics';
import { darkColors } from '../theme';

test('goal rings keep one native drawing view as progress increases, with correct accessible totals', async () => {
  let screen!: Renderer.ReactTestRenderer;
  const render = (value: number) => (
    <GoalRing
      title="Steps"
      value={value}
      target={100}
      detail="Daily target"
      colors={darkColors}
      onPress={() => {}}
    />
  );
  await act(async () => {
    screen = Renderer.create(render(0));
  });
  const count = screen.root.findAll(() => true).length;
  await act(async () => screen.update(render(150)));
  expect(screen.root.findAll(() => true)).toHaveLength(count);
  expect(
    screen.root.findAllByProps({ testID: 'goal-progress-ring' }).length,
  ).toBeGreaterThan(0);
  expect(
    screen.root.findByProps({ testID: 'goal-progress-ring' }).props.progress,
  ).toBe(1);
  expect(
    screen.root.findAll(
      node => node.props.accessibilityValue?.text === '150% of goal',
    ).length,
  ).toBeGreaterThan(0);
  await act(async () => screen.unmount());
});

test('decorative tile motion is finite and read-only tiles have no ambient loop', async () => {
  const motion = jest
    .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
    .mockResolvedValue(false);
  const animation = { start: jest.fn(), stop: jest.fn(), reset: jest.fn() };
  const loop = jest.spyOn(Animated, 'loop').mockReturnValue(animation);
  let screen!: Renderer.ReactTestRenderer;
  try {
    await act(async () => {
      screen = Renderer.create(
        <FitnessTile kind="Health" colors={darkColors} onPress={() => {}}>
          <Text>Health</Text>
        </FitnessTile>,
      );
    });
    expect(loop).toHaveBeenCalledWith(expect.anything(), { iterations: 1 });
    await act(async () => screen.unmount());
    expect(animation.stop).toHaveBeenCalled();
    loop.mockClear();
    await act(async () => {
      screen = Renderer.create(
        <FitnessTile kind="Health" colors={darkColors}>
          <Text>Reading</Text>
        </FitnessTile>,
      );
    });
    expect(loop).not.toHaveBeenCalled();
  } finally {
    await act(async () => screen.unmount());
    loop.mockRestore();
    motion.mockRestore();
  }
});
