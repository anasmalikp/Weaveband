import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { Palette } from './theme';

export default function BodyCompositionGuide({
  colors,
  active,
  contact,
  progress,
}: {
  colors: Palette;
  active: boolean;
  contact?: boolean;
  progress: number;
}) {
  const touch = useRef(new Animated.Value(1)).current;
  const [reduced, setReduced] = useState(true);
  const [foreground, setForeground] = useState(
    AppState.currentState !== 'background',
  );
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
      setForeground(state === 'active'),
    );
    return () => {
      mounted = false;
      motion.remove();
      app.remove();
    };
  }, []);
  useEffect(() => {
    touch.setValue(1);
    if (reduced || !foreground) return;
    // A brief demonstration, never a continuous animation in the background.
    const demo = Animated.loop(
      Animated.sequence([
        Animated.timing(touch, {
          toValue: 0,
          duration: 700,
          useNativeDriver: true,
          isInteraction: false,
        }),
        Animated.timing(touch, {
          toValue: 1,
          duration: 900,
          useNativeDriver: true,
          isInteraction: false,
        }),
      ]),
      { iterations: 3 },
    );
    demo.start();
    return () => demo.stop();
  }, [active, foreground, reduced, touch]);
  const accent = contact === false && active ? colors.heart : colors.accent;
  const bounded = Math.max(0, Math.min(100, progress));
  return (
    <View
      style={[s.card, { backgroundColor: colors.inset }]}
      testID="body-composition-guide"
    >
      <View
        style={s.diagram}
        accessible
        accessibilityLabel="Wear the band on your wrist. Touch the second side button with a finger from your other hand; do not press it."
      >
        <View style={[s.strap, { backgroundColor: colors.secondary }]} />
        <View
          style={[
            s.watch,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[s.screen, { color: accent }]}>BODY</Text>
          <Text style={[s.screenValue, { color: colors.text }]}>
            {active ? `${bounded}%` : 'Ready'}
          </Text>
        </View>
        <View style={[s.firstButton, { backgroundColor: colors.caption }]} />
        <Animated.View
          style={[
            s.contact,
            {
              backgroundColor: accent,
              opacity: touch.interpolate({
                inputRange: [0, 1],
                outputRange: [0.35, 1],
              }),
              transform: [
                {
                  scale: touch.interpolate({
                    inputRange: [0, 1],
                    outputRange: [1.25, 1],
                  }),
                },
              ],
            },
          ]}
        />
        <Animated.View
          style={[
            s.finger,
            {
              backgroundColor: colors.secondary,
              borderColor: accent,
              transform: [
                {
                  translateX: touch.interpolate({
                    inputRange: [0, 1],
                    outputRange: [18, 0],
                  }),
                },
              ],
            },
          ]}
        />
        <Text style={[s.buttonLabel, { color: colors.caption }]}>
          2nd button
        </Text>
      </View>
      <Text
        style={[s.title, { color: colors.text }]}
        accessibilityLiveRegion="polite"
      >
        {active
          ? contact === false
            ? 'Restore contact with the second button'
            : contact === true
            ? 'Contact detected · keep still'
            : 'Touch the second button lightly'
          : 'Before you measure'}
      </Text>
      <Text style={[s.body, { color: colors.caption }]}>
        1. Check your height, weight, age, and sex in Settings → User details.
      </Text>
      <Text style={[s.body, { color: colors.caption }]}>
        2. Wear the band snugly against bare skin and rest your forearm
        comfortably.
      </Text>
      <Text style={[s.body, { color: colors.caption }]}>
        3. Touch the second button with a finger from your other hand. Touch it
        gently; do not press it.
      </Text>
      <Text style={[s.body, { color: colors.caption }]}>
        4. Keep still and maintain contact until the band finishes. If contact
        is lost, reposition your finger.
      </Text>
      {active && (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel="Body composition measurement progress"
          accessibilityValue={{ min: 0, max: 100, now: bounded }}
          style={[s.track, { backgroundColor: colors.divider }]}
        >
          <View
            style={[s.fill, { backgroundColor: accent, width: `${bounded}%` }]}
          />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { padding: 16, borderRadius: 20, gap: 10 },
  diagram: { width: 220, height: 158, alignSelf: 'center', maxWidth: '100%' },
  strap: {
    position: 'absolute',
    width: 40,
    height: 140,
    top: 0,
    left: 66,
    borderRadius: 14,
  },
  watch: {
    position: 'absolute',
    top: 26,
    left: 54,
    width: 64,
    height: 88,
    borderWidth: 2,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  firstButton: {
    position: 'absolute',
    top: 43,
    left: 118,
    width: 5,
    height: 12,
    borderRadius: 3,
  },
  contact: {
    position: 'absolute',
    top: 76,
    left: 116,
    width: 10,
    height: 15,
    borderRadius: 5,
  },
  finger: {
    position: 'absolute',
    top: 76,
    left: 124,
    width: 66,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
  },
  buttonLabel: { position: 'absolute', top: 113, left: 124, fontSize: 11 },
  screen: { fontSize: 9, fontWeight: '700', letterSpacing: 1 },
  screenValue: { fontSize: 15, fontWeight: '600' },
  title: { fontSize: 15, fontWeight: '600' },
  body: { fontSize: 13, lineHeight: 20 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
});
