import React from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { Palette } from './theme';
import type { DeviceRecord } from './health';
import {
  elapsedSeconds,
  recordedSeconds,
  workoutClock,
  workoutMetrics,
  activityFor,
  type SportKey,
  type WorkoutSession,
} from './workouts';

/** One quiet layout, with measurements selected for the activity. */
export default function WorkoutActivityPanel({
  sport,
  session,
  record,
  colors,
  now,
}: {
  sport: SportKey;
  session?: WorkoutSession;
  record?: DeviceRecord;
  colors: Palette;
  now: number;
}) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 360 || fontScale > 1.3;
  const live = !record;
  const data = record ?? session?.data ?? {};
  const metrics = workoutMetrics(data, live);
  const profile = activityFor(sport).profile;
  const metric = (key: string) => metrics.find(item => item.key === key)!;
  const duration = workoutClock(
    record
      ? recordedSeconds(record)
      : session
      ? elapsedSeconds(session, now)
      : 0,
  );
  const fresh = !!session?.telemetryAt && now - session.telemetryAt <= 15000;
  const heartStale =
    live &&
    session?.phase !== 'finished' &&
    typeof data.heartMeasuredAt === 'number' &&
    data.heartMeasuredAt > 0 &&
    now - data.heartMeasuredAt > 15000;
  const status =
    record || session?.phase === 'finished'
      ? 'Workout complete'
      : session?.phase === 'paused'
      ? 'Paused'
      : !session
      ? 'Ready to start'
      : profile === 'heart' && metric('heart').value === '—'
      ? 'Waiting for heart rate'
      : profile === 'heart' && heartStale
      ? 'Waiting for a fresh heart rate'
      : fresh
      ? 'Receiving band measurements'
      : 'Waiting for band readings';
  const primary =
    profile === 'heart'
      ? 'heart'
      : profile === 'mind'
      ? 'duration'
      : profile === 'cycle'
      ? 'speed'
      : 'distance';
  const secondary =
    profile === 'heart'
      ? ['duration', 'energy']
      : profile === 'mind'
      ? ['heart', 'energy']
      : profile === 'cycle'
      ? ['duration', 'distance', 'heart', 'energy']
      : ['duration', 'speed', 'heart', 'energy', 'steps'];
  const reading = (key: string, hero = false) => {
    const item = metric(key);
    const label =
      key === 'duration'
        ? 'Duration'
        : key === 'energy'
        ? 'Energy burned'
        : key === 'heart' && heartStale
        ? 'Last heart rate'
        : key === 'speed' && data.speedSource === 'session_average'
        ? 'Average speed'
        : item.label;
    const value = key === 'duration' ? duration : item.value;
    const unit = key === 'duration' ? '' : item.unit;
    return (
      <View
        key={key}
        testID={`workout-reading-${key}`}
        style={hero ? s.heroReading : [s.reading, compact && s.compactReading]}
      >
        <Text style={[s.label, { color: colors.caption }]}>{label}</Text>
        <View style={[s.valueRow, hero && s.heroValueRow]}>
          <Text
            adjustsFontSizeToFit
            minimumFontScale={0.5}
            numberOfLines={1}
            style={[
              s.value,
              hero && s.heroValue,
              hero && compact && s.compactHeroValue,
              { color: hero && key === 'heart' ? colors.heart : colors.text },
            ]}
          >
            {value}
          </Text>
          {!!unit && (
            <Text style={[s.unit, { color: colors.caption }]}>{unit}</Text>
          )}
        </View>
      </View>
    );
  };
  return (
    <View
      testID={`workout-panel-${sport}`}
      style={[
        s.panel,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={s.statusRow}>
        <View
          style={[
            s.dot,
            {
              backgroundColor:
                live && fresh && session?.phase === 'running'
                  ? colors.accent
                  : colors.inactive,
            },
          ]}
        />
        <Text
          accessibilityLiveRegion="polite"
          style={[s.status, { color: colors.caption }]}
        >
          {status}
        </Text>
      </View>
      {reading(primary, true)}
      <View style={[s.grid, { borderTopColor: colors.border }]}>
        {secondary.map(key => reading(key))}
      </View>
      {session?.gpsDistanceMeters !== undefined && live && (
        <Text style={[s.footnote, { color: colors.caption }]}>
          Location from your phone
        </Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  panel: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 8,
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  status: { flexShrink: 1, fontSize: 12, lineHeight: 18 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  heroReading: {
    paddingTop: 30,
    paddingBottom: 32,
    gap: 8,
    alignItems: 'center',
  },
  label: { fontSize: 13, lineHeight: 20, fontWeight: '500' },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    minWidth: 0,
  },
  heroValueRow: { justifyContent: 'center', width: '100%' },
  value: {
    fontSize: 29,
    fontWeight: '600',
    letterSpacing: -1,
    flexShrink: 1,
    fontVariant: ['tabular-nums'],
  },
  heroValue: { fontSize: 72, fontWeight: '600', letterSpacing: -3 },
  compactHeroValue: { fontSize: 54 },
  unit: { fontSize: 13, fontWeight: '500' },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 24,
    borderTopWidth: 1,
  },
  reading: {
    flexBasis: '40%',
    flexGrow: 1,
    minWidth: 100,
    paddingVertical: 20,
    gap: 8,
  },
  compactReading: { flexBasis: '100%' },
  footnote: { fontSize: 11, lineHeight: 18, paddingBottom: 12 },
});
