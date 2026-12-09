import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  StyleSheet,
  View,
} from 'react-native';
import type { Palette } from './theme';

type Line = [number, number, number, number];
function Stroke({ line: [a, b, c, d], color }: { line: Line; color: string }) {
  const width = Math.hypot(c - a, d - b);
  return (
    <View
      style={[
        s.line,
        {
          width,
          left: (a + c) / 2 - width / 2,
          top: (b + d) / 2 - 1.5,
          backgroundColor: color,
          transform: [{ rotate: `${Math.atan2(d - b, c - a)}rad` }],
        },
      ]}
    />
  );
}
const poses: Record<string, Line[]> = {
  walk: [
    [60, 31, 53, 58],
    [53, 58, 72, 72],
    [72, 72, 77, 96],
    [53, 58, 40, 77],
    [40, 77, 25, 90],
    [56, 40, 75, 50],
    [75, 50, 84, 42],
    [56, 40, 40, 50],
    [40, 50, 29, 45],
  ],
  run: [
    [65, 30, 53, 55],
    [53, 55, 73, 64],
    [73, 64, 83, 82],
    [53, 55, 35, 70],
    [35, 70, 22, 64],
    [61, 39, 74, 48],
    [74, 48, 84, 35],
    [60, 38, 44, 41],
    [44, 41, 35, 30],
  ],
  hike: [
    [60, 31, 54, 57],
    [54, 57, 70, 76],
    [70, 76, 73, 96],
    [54, 57, 40, 78],
    [40, 78, 28, 96],
    [56, 40, 74, 48],
    [74, 48, 85, 42],
    [83, 40, 88, 96],
    [48, 34, 42, 54],
  ],
  yoga: [
    [60, 32, 60, 65],
    [60, 65, 38, 80],
    [38, 80, 74, 80],
    [74, 80, 84, 70],
    [84, 70, 60, 65],
    [60, 45, 42, 58],
    [42, 58, 32, 51],
    [60, 45, 78, 58],
    [78, 58, 89, 51],
  ],
  fitness: [
    [60, 34, 60, 65],
    [60, 65, 46, 93],
    [60, 65, 76, 93],
    [60, 43, 42, 51],
    [42, 51, 32, 33],
    [60, 43, 78, 51],
    [78, 51, 88, 33],
    [22, 28, 43, 28],
    [77, 28, 99, 28],
    [24, 20, 24, 36],
    [40, 20, 40, 36],
    [80, 20, 80, 36],
    [96, 20, 96, 36],
  ],
  cycle: [
    [42, 80, 61, 48],
    [61, 48, 80, 80],
    [80, 80, 42, 80],
    [42, 80, 30, 55],
    [30, 55, 61, 48],
    [61, 48, 72, 42],
    [72, 42, 83, 43],
    [62, 28, 51, 43],
    [51, 43, 72, 51],
    [72, 51, 66, 70],
    [58, 34, 74, 39],
  ],
};
export default function WorkoutMotion({
  kind,
  colors,
  playing,
  size = 140,
  accentColor,
}: {
  kind: string;
  colors: Palette;
  playing: boolean;
  size?: number;
  accentColor?: string;
}) {
  const strokeColor = accentColor ?? colors.accent;
  const progress = useRef(new Animated.Value(0)).current;
  const [reduced, setReduced] = useState(true);
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(value => {
        if (mounted) setReduced(value);
      })
      .catch(() => {});
    const motion = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReduced,
    );
    const app = AppState.addEventListener('change', state =>
      setActive(state === 'active'),
    );
    return () => {
      mounted = false;
      motion.remove();
      app.remove();
    };
  }, []);
  useEffect(() => {
    if (!playing || reduced || !active) {
      progress.setValue(0);
      return;
    }
    const duration = kind === 'yoga' ? 2400 : kind === 'run' ? 450 : 900;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(progress, {
          toValue: 1,
          duration,
          useNativeDriver: true,
        }),
        Animated.timing(progress, {
          toValue: 0,
          duration,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [kind, playing, reduced, active, progress]);
  return (
    <View accessible={false} style={{ width: size, height: size }}>
      <View
        style={[
          s.canvas,
          {
            transform: [{ scale: size / 120 }],
            left: (size - 120) / 2,
            top: (size - 120) / 2,
          },
        ]}
      >
        <Animated.View
          style={[
            s.orbit,
            {
              borderColor: accentColor ?? colors.action,
              transform: [
                {
                  scale: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.9, 1.08],
                  }),
                },
              ],
            },
          ]}
        />
        <Animated.View
          style={[
            s.canvas,
            {
              transform: [
                {
                  translateY: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, kind === 'yoga' ? 0 : -5],
                  }),
                },
              ],
            },
          ]}
        >
          {(kind === 'cycle' ? [26, 72] : []).map(left => (
            <Animated.View
              key={left}
              style={[
                s.wheel,
                {
                  left,
                  borderColor: strokeColor,
                  transform: [
                    {
                      rotate: progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0deg', '180deg'],
                      }),
                    },
                  ],
                },
              ]}
            >
              <View style={[s.spoke, { backgroundColor: strokeColor }]} />
            </Animated.View>
          ))}
          <View
            style={[
              s.head,
              kind === 'run'
                ? s.runHead
                : kind === 'cycle'
                ? s.cycleHead
                : s.personHead,
              {
                borderColor: strokeColor,
              },
            ]}
          />
          {(poses[kind] ?? poses.walk).map((line, i) => (
            <Stroke key={i} line={line} color={strokeColor} />
          ))}
          {kind === 'run' && (
            <>
              <Stroke line={[10, 44, 29, 44]} color={strokeColor} />
              <Stroke line={[5, 55, 24, 55]} color={strokeColor} />
            </>
          )}
        </Animated.View>
        <View style={[s.floor, { backgroundColor: colors.divider }]} />
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  canvas: { position: 'absolute', width: 120, height: 120 },
  line: { position: 'absolute', height: 3, borderRadius: 2 },
  personHead: { left: 53, top: 16 },
  runHead: { left: 63, top: 16 },
  cycleHead: { left: 61, top: 15 },
  orbit: {
    opacity: 0.12,
    position: 'absolute',
    width: 106,
    height: 106,
    left: 7,
    top: 4,
    borderWidth: 1,
    borderRadius: 53,
  },
  head: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderWidth: 3,
    borderRadius: 7,
  },
  floor: { position: 'absolute', bottom: 15, left: 18, right: 18, height: 1 },
  wheel: {
    position: 'absolute',
    top: 64,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
  },
  spoke: { position: 'absolute', top: 13, left: 1, right: 1, height: 2 },
});
