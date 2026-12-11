import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  StyleSheet,
  Text,
  View,
  type TextProps,
  type StyleProp,
  type ViewStyle,
  type ViewProps,
} from 'react-native';

export const FLUID_DURATION = 900;
const MotionContext = createContext(false);

export function FluidMotionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [reduced, setReduced] = useState(true);
  const [active, setActive] = useState(AppState.currentState === 'active');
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
    const app = AppState.addEventListener('change', value =>
      setActive(value === 'active'),
    );
    return () => {
      mounted = false;
      motion.remove();
      app.remove();
    };
  }, []);
  return (
    <MotionContext.Provider value={!reduced && active}>
      {children}
    </MotionContext.Provider>
  );
}
export const useFluidMotion = () => useContext(MotionContext);

export function FluidProgress({
  value,
  color,
  trackColor,
  style,
  ...props
}: ViewProps & { value: number; color: string; trackColor: string }) {
  const target = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  const display = useFluidNumber(target, 1) ?? target;
  return (
    <View
      {...props}
      style={[styles.track, { backgroundColor: trackColor }, style]}
    >
      <View
        style={[
          styles.fill,
          {
            backgroundColor: color,
            width: `${display}%`,
          },
        ]}
      />
    </View>
  );
}

export function useFluidNumber(
  target: number | null | undefined,
  precision = 0,
) {
  const animate = useFluidMotion();
  const valid =
    typeof target === 'number' && Number.isFinite(target) ? target : undefined;
  const [display, setDisplay] = useState<number | undefined>(() =>
    animate && valid !== undefined ? 0 : valid,
  );
  const current = useRef(display);
  const previous = useRef<number | undefined>(undefined);
  useEffect(() => {
    let frame: number | undefined;
    let stopped = false;
    const publish = (value: number | undefined) => {
      current.current = value;
      setDisplay(value);
    };
    if (
      valid === undefined ||
      !animate ||
      current.current === valid ||
      previous.current === valid
    ) {
      previous.current = valid;
      publish(valid);
      return;
    }
    previous.current = valid;
    const from = current.current ?? 0;
    if (current.current === undefined) publish(from);
    const started = Date.now();
    let lastPaint = 0;
    const tick = () => {
      if (stopped) return;
      const elapsed = Date.now() - started;
      const progress = Math.min(1, Math.max(0, elapsed / FLUID_DURATION));
      if (elapsed - lastPaint >= 32 || progress >= 1) {
        lastPaint = elapsed;
        const factor = 10 ** precision;
        publish(
          progress >= 1
            ? valid
            : Math.round(
                (from + (valid - from) * (1 - (1 - progress) ** 3)) * factor,
              ) / factor,
        );
      }
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [animate, valid, precision]);
  return display;
}

export function FluidNumber({
  value,
  format = number => Math.round(number).toLocaleString(),
  precision = 0,
  ...props
}: TextProps & {
  value: number | null | undefined;
  format?: (value: number) => string;
  precision?: number;
}) {
  const display = useFluidNumber(value, precision);
  const valid = typeof value === 'number' && Number.isFinite(value);
  return (
    <Text
      {...props}
      accessibilityLabel={
        props.accessibilityLabel ?? (valid ? format(value) : 'Awaiting data')
      }
    >
      {display === undefined ? '—' : format(display)}
    </Text>
  );
}

export function FluidValue({ value, ...props }: TextProps & { value: string }) {
  const duration = value.match(/^(\d+)h\s+(\d+)m$/);
  const scalar = value.match(
    /^([+-]?\d[\d,]*(?:\.\d+)?)(\s*[a-zA-Z°µμ%/²³]*)$/,
  );
  const target = duration
    ? Number(duration[1]) * 60 + Number(duration[2])
    : scalar
    ? Number(scalar[1].replace(/,/g, ''))
    : undefined;
  const precision = scalar?.[1].split('.')[1]?.length ?? 0;
  const display = useFluidNumber(target, precision);
  let text = value;
  if (display !== undefined && duration)
    text = `${Math.floor(Math.round(display) / 60)}h ${
      Math.round(display) % 60
    }m`;
  else if (display !== undefined && scalar)
    text =
      (scalar[1].includes(',')
        ? display.toLocaleString(undefined, {
            minimumFractionDigits: precision,
            maximumFractionDigits: precision,
          })
        : display.toFixed(precision)) + scalar[2];
  return (
    <Text {...props} accessibilityLabel={props.accessibilityLabel ?? value}>
      {text}
    </Text>
  );
}

export function FluidStatus({
  label,
  style,
  children,
}: {
  label: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const animate = useFluidMotion();
  const entry = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    entry.stopAnimation();
    if (!animate) {
      entry.setValue(1);
      return;
    }
    entry.setValue(0);
    const transition = Animated.timing(entry, {
      toValue: 1,
      duration: 350,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    });
    transition.start();
    return () => transition.stop();
  }, [animate, label, entry]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: entry.interpolate({
            inputRange: [0, 1],
            outputRange: [0.45, 1],
          }),
          transform: [
            {
              translateY: entry.interpolate({
                inputRange: [0, 1],
                outputRange: [3, 0],
              }),
            },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
const styles = StyleSheet.create({
  track: { height: 6, borderRadius: 999, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999 },
});
