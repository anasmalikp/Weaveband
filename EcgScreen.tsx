import React, { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  AppState,
  Image,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import EcgWaveform from './EcgWaveform';
import { ecgClock, type EcgState } from './ecg';
import type { Palette } from './theme';

export default function EcgScreen({
  colors,
  connected,
  supported,
  multiLead,
  checking,
  blocked,
  state,
  start,
  cancel,
}: {
  colors: Palette;
  connected: boolean;
  supported: boolean;
  multiLead: boolean;
  checking: boolean;
  blocked: boolean;
  state: EcgState;
  start: () => void;
  cancel: () => void;
}) {
  const { height } = useWindowDimensions();
  const [reduced, setReduced] = useState(true);
  const [foreground, setForeground] = useState(
    AppState.currentState !== 'background',
  );
  const active = ['preparing', 'recording', 'stopping'].includes(state.phase);
  const recording = state.phase === 'recording';
  const complete = state.phase === 'complete';
  const signal = state.data.samples.some(value => value !== null);
  const disabled = active
    ? state.phase === 'stopping'
    : !connected || !supported || checking || blocked;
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
      setForeground(value === 'active'),
    );
    return () => {
      mounted = false;
      motion.remove();
      app.remove();
    };
  }, []);
  const availability = !connected
    ? 'Connect your band to record an ECG.'
    : checking
    ? 'Checking ECG availability…'
    : !supported
    ? multiLead
      ? 'This band uses multi-lead ECG. Single-lead recording is unavailable.'
      : 'Your band does not support ECG recording.'
    : blocked && !active
    ? 'Finish the current band operation before recording.'
    : undefined;
  const status =
    state.phase === 'preparing'
      ? 'Preparing your band'
      : state.phase === 'stopping'
      ? 'Finishing recording'
      : complete
      ? 'Recording complete'
      : state.phase === 'error'
      ? 'Let’s try again'
      : state.phase === 'cancelled'
      ? 'Recording stopped'
      : recording
      ? state.data.contact
        ? 'Touch the second button'
        : 'Keep a steady contact'
      : 'A moment for your heart';
  return (
    <View testID="ecg-screen" style={s.page}>
      <View style={s.heading}>
        <View style={s.labelRow}>
          <View
            style={[
              s.dot,
              { backgroundColor: recording ? colors.heart : colors.inactive },
            ]}
          />
          <Text style={[s.eyebrow, { color: colors.caption }]}>
            {recording
              ? 'LIVE RECORDING'
              : complete
              ? 'YOUR RECORDING'
              : 'ELECTROCARDIOGRAM'}
          </Text>
        </View>
        <Text
          style={[s.time, { color: colors.muted }]}
          accessibilityLabel={`Elapsed ${ecgClock(state.elapsedSeconds)}`}
        >
          {ecgClock(state.elapsedSeconds)}
        </Text>
      </View>
      <View
        style={[
          s.canvasCard,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <View style={s.readings} testID="ecg-measurements">
          <View style={s.heartMetric}>
            <View style={s.labelRow}>
              <Image
                source={require('./assets/icons/heart.png')}
                style={[s.heartIcon, { tintColor: colors.heart }]}
                accessible={false}
              />
              <Text style={[s.caption, { color: colors.caption }]}>
                Heart rate
              </Text>
            </View>
            <Text
              style={[s.bpm, { color: colors.text }]}
              accessibilityLabel={`Heart rate ${
                state.data.heartRate ?? 'unavailable'
              } beats per minute`}
            >
              {state.data.heartRate ?? '—'}
              <Text style={[s.unit, { color: colors.caption }]}> bpm</Text>
            </Text>
          </View>
          <View style={[s.hrv, { borderColor: colors.divider }]}>
            <Text style={[s.caption, { color: colors.caption }]}>HRV</Text>
            <Text style={[s.hrvValue, { color: colors.text }]}>
              {state.data.hrv ?? '—'}
            </Text>
            <Text style={[s.tiny, { color: colors.caption }]}>
              Band value · unit unverified
            </Text>
          </View>
        </View>
        <View
          style={[
            s.waveArea,
            { height: Math.max(180, Math.min(300, height * 0.26)) },
          ]}
        >
          <EcgWaveform
            testID="ecg-waveform"
            style={StyleSheet.absoluteFill}
            data={state.data}
            live={active}
            playing={recording && foreground && !reduced}
            signalColor={colors.heart}
            gridColor={colors.divider}
            accessible
            accessibilityLabel={
              signal
                ? 'ECG waveform, relative amplitude, not clinically calibrated'
                : 'No ECG waveform received'
            }
          />
          {!signal && (
            <View style={s.empty} pointerEvents="none">
              <Text style={[s.emptyTitle, { color: colors.muted }]}>
                {recording
                  ? 'Waiting for your signal'
                  : 'Your rhythm, in focus'}
              </Text>
              <Text style={[s.emptyCaption, { color: colors.caption }]}>
                {recording
                  ? 'Keep a finger from your other hand lightly touching the band’s second button.'
                  : 'Start a recording to see your band’s ECG.'}
              </Text>
            </View>
          )}
        </View>
        <View style={s.plotFooter}>
          <Text style={[s.tiny, { color: colors.caption }]}>
            {complete ? 'Signal overview' : '6-second signal window'} ·
            Auto-scaled
          </Text>
          <Text style={[s.tiny, { color: colors.caption }]}>
            {state.data.sampleRate
              ? `${state.data.sampleRate} Hz`
              : 'Relative amplitude'}
          </Text>
        </View>
        <View
          style={[s.track, { backgroundColor: colors.divider }]}
          accessibilityRole="progressbar"
          accessibilityLabel="Band ECG recording progress"
          accessibilityValue={{ min: 0, max: 100, now: state.data.progress }}
        >
          <View
            style={[
              s.fill,
              {
                backgroundColor: colors.heart,
                width: `${state.data.progress}%`,
              },
            ]}
          />
        </View>
      </View>
      <View style={s.guidance}>
        <Text
          style={[s.statusTitle, { color: colors.text }]}
          accessibilityLiveRegion="polite"
        >
          {status}
        </Text>
        <Text style={[s.body, { color: colors.caption }]}>
          {complete
            ? 'Your band’s signal is ready to review.'
            : state.phase === 'stopping'
            ? 'Waiting for your band to confirm.'
            : active
            ? 'Rest your arm. Keep your finger on the second button until your band finishes. Touch it; do not press it.'
            : 'Wear the band snugly, rest your arm, and lightly touch the second button with a finger from your other hand. Do not press the button.'}
        </Text>
      </View>
      {!!availability && (
        <Text style={[s.notice, { color: colors.caption }]}>
          {availability}
        </Text>
      )}
      {!!state.error && (
        <Text
          style={[s.body, { color: colors.errorText }]}
          accessibilityRole="alert"
        >
          {state.error}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          active
            ? 'Stop ECG recording'
            : complete
            ? 'Record ECG again'
            : 'Start ECG recording'
        }
        disabled={disabled}
        onPress={active ? cancel : start}
        style={({ pressed }) => [
          s.button,
          {
            backgroundColor: active ? colors.heartSurface : colors.action,
            borderColor: active ? colors.heartBorder : colors.action,
            opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
          },
        ]}
      >
        {active && (
          <View style={[s.stopIcon, { backgroundColor: colors.heart }]} />
        )}
        <Text
          style={[
            s.buttonLabel,
            { color: active ? colors.heart : colors.onAccent },
          ]}
        >
          {state.phase === 'stopping'
            ? 'Stopping…'
            : active
            ? 'Stop recording'
            : complete
            ? 'Record again'
            : 'Start ECG recording'}
        </Text>
        {!active && (
          <Text style={[s.buttonDetail, { color: colors.onAccent }]}>
            Up to 60 sec
          </Text>
        )}
      </Pressable>
      <Text style={[s.footnote, { color: colors.caption }]}>
        Band signal preview · Not a calibrated clinical ECG or rhythm diagnosis.
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  page: { gap: 12 },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { height: 5, width: 5, borderRadius: 3 },
  eyebrow: { fontSize: 9, fontWeight: '600', letterSpacing: 1.4 },
  time: { fontSize: 15, fontVariant: ['tabular-nums'] },
  canvasCard: { borderWidth: 1, borderRadius: 30, overflow: 'hidden' },
  readings: {
    padding: 20,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
  },
  heartMetric: { flex: 1 },
  heartIcon: { height: 13, width: 13, resizeMode: 'contain' },
  caption: { fontSize: 12 },
  bpm: {
    fontSize: 58,
    lineHeight: 72,
    fontWeight: '300',
    letterSpacing: -3,
    fontVariant: ['tabular-nums'],
  },
  unit: { fontSize: 13, fontWeight: '400', letterSpacing: 0 },
  hrv: { borderLeftWidth: StyleSheet.hairlineWidth, paddingLeft: 22, gap: 8 },
  hrvValue: { fontSize: 27, fontWeight: '400', fontVariant: ['tabular-nums'] },
  tiny: { fontSize: 9, lineHeight: 15 },
  waveArea: { overflow: 'hidden' },
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    padding: 26,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '400',
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  emptyCaption: { fontSize: 11, textAlign: 'center', lineHeight: 18 },
  plotFooter: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  track: { height: 3, overflow: 'hidden' },
  fill: { height: 3, borderRadius: 2 },
  guidance: {
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingTop: 2,
  },
  statusTitle: { fontSize: 18, fontWeight: '500', letterSpacing: -0.6 },
  body: { fontSize: 11, lineHeight: 18, textAlign: 'center' },
  notice: { fontSize: 12, lineHeight: 18, textAlign: 'center' },
  button: {
    minHeight: 56,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 22,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  stopIcon: { width: 11, height: 11, borderRadius: 3 },
  buttonLabel: { fontSize: 14, fontWeight: '600' },
  buttonDetail: { fontSize: 10, opacity: 0.65, marginLeft: 'auto' },
  footnote: {
    fontSize: 9,
    lineHeight: 15,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
});
