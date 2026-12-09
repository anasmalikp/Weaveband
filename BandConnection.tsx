import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { Palette } from './theme';

/** Brief local celebration; rendered only after Bluetooth authentication succeeds. */
export default function BandConnection({ colors }: { colors: Palette }) {
  const [reduced, setReduced] = useState<boolean | undefined>(undefined);
  const entrance = useRef(new Animated.Value(0)).current;
  const check = useRef(new Animated.Value(0)).current;
  const ripple = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(value => {
        if (mounted) setReduced(value);
      })
      .catch(() => {
        if (mounted) setReduced(true);
      });
    const listener = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReduced,
    );
    return () => {
      mounted = false;
      listener.remove();
    };
  }, []);
  useEffect(() => {
    if (reduced === undefined) return;
    if (reduced) {
      entrance.setValue(1);
      check.setValue(1);
      ripple.setValue(1);
      return;
    }
    entrance.setValue(0);
    check.setValue(0);
    ripple.setValue(0);
    const animation = Animated.parallel([
      Animated.spring(entrance, {
        toValue: 1,
        speed: 12,
        bounciness: 5,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(180),
        Animated.spring(check, {
          toValue: 1,
          speed: 16,
          bounciness: 7,
          useNativeDriver: true,
        }),
      ]),
      Animated.timing(ripple, {
        toValue: 1,
        duration: 1000,
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [reduced, entrance, check, ripple]);
  return (
    <View
      testID="band-connected-success"
      accessibilityRole="alert"
      style={[
        s.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={s.illustration} accessible={false}>
        <Animated.View
          style={[
            s.ripple,
            {
              borderColor: colors.action,
              opacity: ripple.interpolate({
                inputRange: [0, 1],
                outputRange: [0.7, 0],
              }),
              transform: [
                {
                  scale: ripple.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.7, 1.3],
                  }),
                },
              ],
            },
          ]}
        />
        <Animated.View
          style={[
            s.band,
            {
              transform: [
                {
                  scale: entrance.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.85, 1],
                  }),
                },
                { rotate: '-22deg' },
              ],
            },
          ]}
        >
          <View style={s.strap} />
          <View style={s.body}>
            <View style={s.seam} />
            <View style={[s.led, { backgroundColor: colors.action }]} />
          </View>
        </Animated.View>
        <Animated.View
          style={[
            s.check,
            {
              backgroundColor: colors.action,
              borderColor: colors.surface,
              transform: [{ scale: check }],
            },
          ]}
        >
          <Text style={[s.checkText, { color: colors.onAccent }]}>✓</Text>
        </Animated.View>
      </View>
      <View style={s.copy}>
        <Text style={[s.title, { color: colors.text }]}>
          Connected successfully
        </Text>
        <Text style={[s.subtitle, { color: colors.muted }]}>
          Your band is ready. Let’s move.
        </Text>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 16,
    borderRadius: 22,
    borderWidth: 1,
  },
  illustration: {
    width: 84,
    height: 84,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ripple: {
    position: 'absolute',
    width: 78,
    height: 78,
    borderWidth: 1,
    borderRadius: 39,
  },
  band: { width: 64, height: 80 },
  strap: {
    position: 'absolute',
    left: 18,
    top: 4,
    width: 28,
    height: 72,
    borderRadius: 14,
    backgroundColor: '#151D17',
    borderWidth: 1,
    borderColor: '#536750',
  },
  body: {
    position: 'absolute',
    left: 13,
    top: 22,
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: '#222E24',
    borderWidth: 1,
    borderColor: '#72816C',
    alignItems: 'center',
  },
  seam: {
    position: 'absolute',
    top: 3,
    left: 5,
    right: 5,
    height: 1,
    backgroundColor: '#536750',
  },
  led: {
    width: 3,
    height: 3,
    borderRadius: 2,
    position: 'absolute',
    bottom: 6,
  },
  check: {
    position: 'absolute',
    bottom: 2,
    right: 0,
    width: 29,
    height: 29,
    borderRadius: 15,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkText: { fontSize: 15, fontWeight: '800' },
  copy: { flex: 1, gap: 5 },
  title: { fontSize: 15, fontWeight: '600', letterSpacing: -0.3 },
  subtitle: { fontSize: 12, lineHeight: 18 },
});
