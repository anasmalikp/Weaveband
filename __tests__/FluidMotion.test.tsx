import React from 'react';
import {
  AccessibilityInfo,
  AppState,
  Text,
  type AppStateStatus,
} from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import { FluidMotionProvider, FluidNumber } from '../FluidMotion';

let screen: Renderer.ReactTestRenderer;
let previousState: typeof AppState.currentState;
const listeners = new Set<(state: AppStateStatus) => void>();
const frames = new Set<number>();
const render = (value: number | null) => (
  <FluidMotionProvider>
    <FluidNumber value={value} format={number => String(Math.round(number))} />
  </FluidMotionProvider>
);
const displayed = () => Number(screen.root.findByType(Text).props.children);
beforeEach(() => {
  jest.useFakeTimers();
  jest
    .spyOn(globalThis, 'requestAnimationFrame')
    .mockImplementation(callback => {
      const id = setTimeout(() => {
        frames.delete(id as unknown as number);
        callback(Date.now());
      }, 16) as unknown as number;
      frames.add(id);
      return id;
    });
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(id => {
    if (id == null) return;
    frames.delete(id);
    clearTimeout(id);
  });
  previousState = AppState.currentState;
  AppState.currentState = 'active';
  jest
    .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
    .mockResolvedValue(false);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, callback) => {
    listeners.add(callback);
    return { remove: () => listeners.delete(callback) };
  });
});
afterEach(async () => {
  if (screen) await act(async () => screen.unmount());
  AppState.currentState = previousState;
  listeners.clear();
  frames.clear();
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('digits ease up from zero and smoothly retarget downward from the displayed value', async () => {
  await act(async () => {
    screen = Renderer.create(render(null));
  });
  await act(async () => screen.update(render(80)));
  expect(displayed()).toBe(0);
  expect(screen.root.findByType(Text).props.accessibilityLabel).toBe('80');
  await act(async () => {
    await jest.advanceTimersByTimeAsync(450);
  });
  const middle = displayed();
  expect(middle).toBeGreaterThan(0);
  expect(middle).toBeLessThan(80);
  await act(async () => screen.update(render(20)));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(450);
  });
  expect(displayed()).toBeLessThan(middle);
  expect(displayed()).toBeGreaterThan(20);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(500);
  });
  expect(displayed()).toBe(20);
  expect(frames.size).toBe(0);
});

test('backgrounding cancels frames and returning does not replay the count-up', async () => {
  await act(async () => {
    screen = Renderer.create(render(null));
  });
  await act(async () => screen.update(render(75)));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(150);
  });
  await act(async () => listeners.forEach(listener => listener('background')));
  expect(displayed()).toBe(75);
  expect(frames.size).toBe(0);
  await act(async () => listeners.forEach(listener => listener('active')));
  expect(displayed()).toBe(75);
  expect(frames.size).toBe(0);
});

test('reduced motion shows exact values immediately and missing data remains a dash', async () => {
  jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValue(true);
  await act(async () => {
    screen = Renderer.create(render(65));
  });
  expect(displayed()).toBe(65);
  await act(async () => screen.update(render(40)));
  expect(displayed()).toBe(40);
  expect(frames.size).toBe(0);
  await act(async () => screen.update(render(null)));
  expect(screen.root.findByType(Text).props.children).toBe('—');
});
