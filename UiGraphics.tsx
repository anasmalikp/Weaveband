import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { Palette } from './theme';
import ProgressRing from './ProgressRing';
import { FluidNumber } from './FluidMotion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type TileTone = {
  accent: string;
  gradient: string;
  border: string;
  glow: string;
  surface: string;
};

const tileHex: Record<string, { dark: string; light: string }> = {
  BATTERY: { dark: '#34D399', light: '#059669' },
  'Readiness score': { dark: '#67DCC5', light: '#137D70' },
  'Sleep score': { dark: '#B5A0F5', light: '#8164CF' },
  'Stress score': { dark: '#E9B487', light: '#A76C3E' },
  'LATEST PULSE': { dark: '#FB7185', light: '#E11D48' },
  'HEART RATE': { dark: '#FB7185', light: '#E11D48' },
  heartRate: { dark: '#FB7185', light: '#E11D48' },
  STEPS: { dark: '#9DD9B5', light: '#287B55' },
  DISTANCE: { dark: '#38BDF8', light: '#0284C7' },
  ENERGY: { dark: '#FB923C', light: '#EA580C' },
  'LATEST SLEEP': { dark: '#B5A7F0', light: '#7051B4' },
  sleep: { dark: '#818CF8', light: '#4F46E5' },
  Health: { dark: '#FB7185', light: '#E11D48' },
  ECG: { dark: '#F39AAE', light: '#B44464' },
  Workouts: { dark: '#A3E635', light: '#4D7C0F' },
  Settings: { dark: '#2DD4BF', light: '#0D9488' },
  Safety: { dark: '#FBBF24', light: '#B45309' },
  temperature: { dark: '#FB923C', light: '#EA580C' },
  hrv: { dark: '#A78BFA', light: '#7C3AED' },
  oxygen: { dark: '#38BDF8', light: '#0284C7' },
  bloodPressure: { dark: '#F43F5E', light: '#BE123C' },
  stress: { dark: '#2DD4BF', light: '#0F766E' },
  periodic: { dark: '#2DD4BF', light: '#0D9488' },
  glucose: { dark: '#FACC15', light: '#A16207' },
  bloodComponents: { dark: '#F472B6', light: '#BE185D' },
  bodyComposition: { dark: '#34D399', light: '#059669' },
  OUTDOOR_WALK: { dark: '#34D399', light: '#059669' },
  OUTDOOR_RUNNING: { dark: '#FB923C', light: '#EA580C' },
  INDOOR_RUNNING: { dark: '#FB7185', light: '#E11D48' },
  CYCLING: { dark: '#38BDF8', light: '#0284C7' },
  HIKE: { dark: '#A3E635', light: '#15803D' },
  YOGA: { dark: '#A78BFA', light: '#6D28D9' },
  FITNESS: { dark: '#FACC15', light: '#65A30D' },
};

function rgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function tilePalette(kind: string, colors: Palette): TileTone {
  const isDark = colors.background === '#101216';
  const entry = tileHex[kind];
  const accent = entry ? (isDark ? entry.dark : entry.light) : colors.accent;
  const secondary = colors.surface;
  return {
    accent,
    gradient: isDark
      ? `linear-gradient(145deg, ${rgba(accent, 0.13)} 0%, ${rgba(
          accent,
          0.05,
        )} 44%, ${secondary} 100%)`
      : `linear-gradient(145deg, ${rgba(accent, 0.04)} 0%, ${rgba(
          accent,
          0.04,
        )} 48%, ${secondary} 100%)`,
    border: rgba(accent, isDark ? 0.12 : 0.08),
    glow: rgba(accent, isDark ? 0.07 : 0.04),
    surface: secondary,
  };
}

export function cardBackground(colors: Palette, accentHex?: string) {
  const isDark = colors.background === '#101216';
  const base = colors.surface;
  const edge = colors.surface;
  const tint = accentHex ?? colors.accent;
  return {
    backgroundColor: base,
    backgroundImage: isDark
      ? `linear-gradient(155deg, ${rgba(
          tint,
          0.14,
        )} 0%, ${base} 46%, ${edge} 100%)`
      : `linear-gradient(155deg, ${rgba(
          tint,
          0.1,
        )} 0%, ${base} 52%, ${edge} 100%)`,
    borderColor: isDark ? rgba(tint, 0.24) : colors.border,
  };
}

export function FitnessTile({
  kind,
  colors,
  index = 0,
  style,
  onPress,
  accessibilityRole,
  accessibilityLabel,
  accessibilityHint,
  accessibilityValue,
  testID,
  children,
}: {
  kind: string;
  colors: Palette;
  index?: number;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityRole?: 'button' | 'none';
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityValue?: React.ComponentProps<
    typeof Pressable
  >['accessibilityValue'];
  testID?: string;
  children: React.ReactNode;
}) {
  const tone = tilePalette(kind, colors);
  const [reduced, setReduced] = useState(true);
  const [active, setActive] = useState(AppState.currentState !== 'background');
  const enter = useRef(new Animated.Value(1)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(1)).current;
  const interactive = !!onPress;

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
    if (reduced) {
      enter.setValue(1);
      return;
    }
    enter.setValue(0);
    const anim = Animated.timing(enter, {
      toValue: 1,
      duration: 360,
      delay: Math.min(index, 8) * 45,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    });
    anim.start();
    return () => anim.stop();
  }, [reduced, index, enter]);

  useEffect(() => {
    if (reduced || !active || !interactive) {
      pulse.setValue(0);
      return;
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 2400,
          delay: (index % 5) * 180,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
          isInteraction: false,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 2400,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
          isInteraction: false,
        }),
      ]),
      { iterations: 1 },
    );
    anim.start();
    return () => anim.stop();
  }, [reduced, active, index, pulse, interactive]);

  const cardStyle = [
    s.tileBase,
    style,
    {
      backgroundColor: tone.surface,
      backgroundImage: onPress ? tone.gradient : undefined,
      borderColor: onPress ? tone.accent + '55' : colors.border,
    },
    {
      opacity: enter,
      transform: [
        {
          translateY: enter.interpolate({
            inputRange: [0, 1],
            outputRange: [10, 0],
          }),
        },
        {
          scale: Animated.multiply(
            press,
            enter.interpolate({
              inputRange: [0, 1],
              outputRange: [0.96, 1],
            }),
          ),
        },
      ],
    },
  ];

  const inner = (
    <>
      {onPress && (
        <Animated.View
          pointerEvents="none"
          accessible={false}
          style={[
            s.tileGlow,
            {
              backgroundColor: tone.glow,
              opacity: pulse.interpolate({
                inputRange: [0, 1],
                outputRange: [0.45, 0.95],
              }),
              transform: [
                {
                  scale: pulse.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.92, 1.18],
                  }),
                },
              ],
            },
          ]}
        />
      )}
      {children}
    </>
  );

  if (onPress) {
    return (
      <AnimatedPressable
        accessibilityRole={accessibilityRole ?? 'button'}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityValue={accessibilityValue}
        testID={testID}
        onPress={onPress}
        onPressIn={() => {
          if (!reduced) {
            Animated.spring(press, {
              toValue: 0.97,
              useNativeDriver: true,
              isInteraction: false,
              speed: 30,
              bounciness: 0,
            }).start();
          }
        }}
        onPressOut={() => {
          if (!reduced) {
            Animated.spring(press, {
              toValue: 1,
              useNativeDriver: true,
              isInteraction: false,
              speed: 22,
              bounciness: 4,
            }).start();
          }
        }}
        style={cardStyle}
      >
        {inner}
      </AnimatedPressable>
    );
  }

  return (
    <Animated.View testID={testID} style={cardStyle}>
      {inner}
    </Animated.View>
  );
}

type Line = [number, number, number, number];
const paths: Record<string, Line[]> = {
  Health: [
    [2, 12, 6, 12],
    [6, 12, 9, 4],
    [9, 4, 14, 21],
    [14, 21, 18, 10],
    [18, 10, 22, 10],
  ],
  Workouts: [
    [7, 7, 7, 17],
    [17, 7, 17, 17],
    [3, 9, 3, 15],
    [21, 9, 21, 15],
    [7, 12, 17, 12],
    [3, 12, 7, 12],
    [17, 12, 21, 12],
  ],
  Settings: [
    [3, 6, 21, 6],
    [3, 12, 21, 12],
    [3, 18, 21, 18],
    [8, 3, 8, 9],
    [16, 9, 16, 15],
    [10, 15, 10, 21],
  ],
  Safety: [
    [12, 2, 21, 6],
    [21, 6, 20, 15],
    [20, 15, 12, 22],
    [12, 22, 4, 15],
    [4, 15, 3, 6],
    [3, 6, 12, 2],
    [8, 12, 11, 15],
    [11, 15, 16, 9],
  ],
  STEPS: [
    [4, 20, 20, 20],
    [20, 20, 21, 16],
    [21, 16, 13, 12],
    [13, 12, 9, 5],
    [9, 5, 5, 5],
    [5, 5, 4, 20],
    [8, 13, 12, 13],
  ],
  DISTANCE: [
    [3, 19, 8, 5],
    [8, 5, 16, 19],
    [16, 19, 21, 5],
    [6, 20, 10, 20],
  ],
  ENERGY: [
    [14, 2, 5, 14],
    [5, 14, 12, 14],
    [12, 14, 10, 22],
    [10, 22, 20, 9],
    [20, 9, 13, 9],
    [13, 9, 14, 2],
  ],
  BATTERY: [
    [2, 6, 20, 6],
    [20, 6, 20, 18],
    [20, 18, 2, 18],
    [2, 18, 2, 6],
    [23, 10, 23, 14],
    [6, 10, 6, 14],
    [10, 10, 10, 14],
    [14, 10, 14, 14],
  ],
  'LATEST SLEEP': [
    [16, 3, 8, 5],
    [8, 5, 4, 11],
    [4, 11, 6, 18],
    [6, 18, 13, 21],
    [13, 21, 21, 17],
    [21, 17, 14, 15],
    [14, 15, 11, 10],
    [11, 10, 12, 5],
    [12, 5, 16, 3],
  ],
};
export function TileIcon({
  name,
  color,
  size = 24,
}: {
  name: string;
  color: string;
  size?: number;
}) {
  const lines = paths[name] ?? paths.Health;
  return (
    <View accessible={false} style={{ width: size, height: size }}>
      {lines.map(([x1, y1, x2, y2], i) => {
        const scale = size / 24;
        const length = Math.hypot(x2 - x1, y2 - y1) * scale;
        return (
          <View
            key={i}
            style={[
              s.iconLine,
              {
                backgroundColor: color,
                width: length,
                left: ((x1 + x2) * scale) / 2 - length / 2,
                top: ((y1 + y2) * scale) / 2 - 1,
                transform: [{ rotate: `${Math.atan2(y2 - y1, x2 - x1)}rad` }],
              },
            ]}
          />
        );
      })}
    </View>
  );
}

export function GoalRing({
  title,
  value,
  target,
  detail,
  colors,
  onPress,
}: {
  title: string;
  value?: number;
  target?: number;
  detail: string;
  colors: Palette;
  onPress: () => void;
}) {
  const known = value !== undefined && target !== undefined && target > 0;
  const percent = known
    ? Math.round(Math.max(0, value / target) * 100)
    : undefined;
  const progress = Math.min(1, (percent ?? 0) / 100);
  const tone = tilePalette(
    title === 'Sleep' ? 'LATEST SLEEP' : 'STEPS',
    colors,
  );
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        s.card,
        {
          backgroundColor: tone.surface,
          backgroundImage: tone.gradient,
          borderColor: tone.border,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
      accessible
      accessibilityLabel={`Open ${title.toLowerCase()} goal details`}
      accessibilityHint={detail}
      accessibilityValue={{
        text: `${
          percent === undefined
            ? 'Awaiting readings or goal'
            : `${percent}% of goal`
        }`,
      }}
    >
      <View style={s.ring}>
        <ProgressRing
          testID="goal-progress-ring"
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          progress={progress}
          ringColor={tone.accent}
          trackColor={tone.accent + '20'}
        />
        <FluidNumber
          value={percent}
          format={number => `${Math.round(number)}%`}
          style={[s.percent, { color: colors.text }]}
        />
        <Text style={[s.centerLabel, { color: colors.caption }]}>
          {target ? 'OF GOAL' : 'SET GOAL'}
        </Text>
      </View>
      <Text style={[s.title, { color: colors.text }]}>{title}</Text>
      <Text style={[s.detail, { color: colors.caption }]}>{detail}</Text>
      <Text style={[s.detail, { color: colors.accent }]}>View details ›</Text>
    </Pressable>
  );
}
const s = StyleSheet.create({
  tileBase: {
    overflow: 'hidden',
    position: 'relative',
  },
  tileGlow: {
    position: 'absolute',
    right: -28,
    top: -28,
    width: 112,
    height: 112,
    borderRadius: 56,
  },
  tileBar: {
    position: 'absolute',
    left: 20,
    top: 0,
    width: 44,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  iconLine: { position: 'absolute', height: 2, borderRadius: 1 },
  card: {
    flex: 1,
    minWidth: 120,
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 28,
    padding: 18,
    gap: 7,
  },
  ring: {
    width: 112,
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
  },
  percent: { fontSize: 25, fontWeight: '600', fontVariant: ['tabular-nums'] },
  centerLabel: {
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 4,
  },
  title: { fontSize: 14, fontWeight: '600' },
  detail: { fontSize: 11, textAlign: 'center', lineHeight: 16 },
});
