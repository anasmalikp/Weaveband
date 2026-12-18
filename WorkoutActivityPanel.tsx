import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Palette } from './theme';
import type { DeviceRecord } from './health';
import {
  elapsedSeconds,
  numberField,
  recordedSeconds,
  workoutCadence,
  workoutClock,
  workoutMetrics,
  type SportKey,
  type WorkoutSession,
} from './workouts';

/** Activity-specific presentation. Values come from reports; unavailable values stay blank. */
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
  const live = !record;
  const data = record ?? session?.data ?? {};
  const metrics = workoutMetrics(data, live);
  const metric = (key: string) => metrics.find(item => item.key === key)!;
  const clock = workoutClock(
    record
      ? recordedSeconds(record)
      : session
      ? elapsedSeconds(session, now)
      : 0,
  );
  const fresh = !!session?.telemetryAt && now - session.telemetryAt <= 15000;
  const cadence = workoutCadence(session);
  const pulse = session?.samples ?? [];
  const reportedPeak = record
    ? numberField(record, 'maxHeartRateBpm', 'maxHeartRate')
    : undefined;
  const maxPulse =
    reportedPeak !== undefined && reportedPeak >= 25 && reportedPeak <= 240
      ? String(Math.round(reportedPeak))
      : pulse.length
      ? String(Math.max(...pulse.map(point => point.bpm)))
      : '—';
  const skin = { backgroundColor: colors.inset, borderColor: colors.border };
  const text = { color: colors.text };
  const muted = { color: colors.caption };
  const value = (key: string, large = false, label?: string) => {
    const item = metric(key);
    const stalePulse =
      live &&
      typeof data.heartMeasuredAt === 'number' &&
      data.heartMeasuredAt > 0 &&
      now - data.heartMeasuredAt > 15000;
    const sourceLabel =
      key === 'heart' && stalePulse
        ? 'Last reported heart rate'
        : key === 'energy' && data.energySource === 'daily_counter_change'
        ? 'Energy · band counter change'
        : key === 'speed' && data.speedSource === 'session_average'
        ? 'Average speed'
        : label ?? item.label;
    return (
      <View key={key} style={[s.reading, large && s.primary]}>
        <Text style={[s.label, muted]}>{sourceLabel}</Text>
        <Text
          adjustsFontSizeToFit
          numberOfLines={1}
          style={[s.value, large && s.large, text]}
        >
          {item.value}
        </Text>
        <Text style={[s.unit, muted]}>{item.unit}</Text>
      </View>
    );
  };
  const time = (large = false) => (
    <View style={s.reading}>
      <Text style={[s.label, muted]}>
        {record ? 'Recorded duration' : 'Session clock'}
      </Text>
      <Text
        adjustsFontSizeToFit
        numberOfLines={1}
        style={[s.clock, large && s.largeClock, text]}
      >
        {clock}
      </Text>
    </View>
  );
  const cadenceView = (
    <View style={s.reading}>
      <Text style={[s.label, muted]}>Cadence</Text>
      <Text style={[s.value, text]}>{cadence ?? '—'}</Text>
      <Text style={[s.unit, muted]}>steps/min · from counter updates</Text>
    </View>
  );
  const pair = (a: React.ReactNode, b: React.ReactNode) => (
    <View style={[s.row, skin]}>
      {a}
      {b}
    </View>
  );
  let screen: React.ReactNode;
  switch (sport) {
    case 'OUTDOOR_WALK':
      screen = (
        <>
          <Text style={[s.section, muted]}>YOUR WALK</Text>
          {pair(value('distance', true), value('steps'))}
          {pair(time(), value('speed'))}
          {pair(value('heart'), value('energy'))}
          {cadenceView}
        </>
      );
      break;
    case 'OUTDOOR_RUNNING':
      screen = (
        <>
          <Text style={[s.section, muted]}>RUN PERFORMANCE</Text>
          <View style={[s.speedStage, skin]}>
            {value('speed', true)}
            {cadenceView}
          </View>
          {pair(value('distance'), time())}
          {pair(value('heart'), value('energy'))}
        </>
      );
      break;
    case 'INDOOR_RUNNING':
      screen = (
        <>
          <Text style={[s.section, muted]}>INDOOR TRAINING</Text>
          <View style={[s.treadmill, skin]}>
            {value('speed', true)}
            {time()}
          </View>
          {pair(value('distance'), value('steps'))}
          {pair(cadenceView, value('heart'))}
          <Text style={[s.note, muted]}>
            Distance is shown only when the band reports it. Steps are not
            converted using a guessed stride.
          </Text>
        </>
      );
      break;
    case 'OUTDOOR_RIDING':
      screen = (
        <>
          <Text style={[s.section, muted]}>RIDE DASHBOARD</Text>
          <View style={[s.ride, { borderColor: colors.accent }]}>
            {value('speed', true)}
          </View>
          {pair(value('distance'), time())}
          {pair(value('heart'), value('energy'))}
        </>
      );
      break;
    case 'HIKE':
      screen = (
        <>
          <Text style={[s.section, muted]}>TRAIL TIME</Text>
          <View style={[s.trail, { borderColor: colors.accent }]}>
            {time(true)}
            {value('distance', true)}
          </View>
          {pair(value('steps'), value('heart'))}
          {pair(value('speed'), value('energy'))}
        </>
      );
      break;
    case 'YOGA':
      screen = (
        <>
          <Text style={[s.section, muted]}>YOUR PRACTICE</Text>
          <View
            style={[
              s.practice,
              {
                borderColor: colors.sleepBorder,
                backgroundColor: colors.sleepSurface,
              },
            ]}
          >
            {time(true)}
          </View>
          {pair(value('heart'), value('energy'))}
          <Text style={[s.note, muted]}>
            Session time and reported pulse. No distance or step targets during
            your practice.
          </Text>
        </>
      );
      break;
    case 'FITNESS':
      screen = (
        <>
          <Text style={[s.section, muted]}>TRAINING INTENSITY</Text>
          <View
            style={[
              s.strength,
              {
                backgroundColor: colors.heartSurface,
                borderColor: colors.heartBorder,
              },
            ]}
          >
            {value('heart', true)}
            <View style={s.reading}>
              <Text style={[s.label, muted]}>
                {record ? 'Peak heart rate' : 'Recent peak'}
              </Text>
              <Text style={[s.value, text]}>{maxPulse}</Text>
              <Text style={[s.unit, muted]}>
                {record ? 'bpm · band summary' : 'bpm · recent samples'}
              </Text>
            </View>
          </View>
          {pair(time(), value('energy'))}
          <Text style={[s.note, muted]}>
            Track time, pulse and energy. Repetitions and sets are not supplied
            by this band.
          </Text>
        </>
      );
  }
  return (
    <View testID={`workout-panel-${sport}`} style={s.panel}>
      {live && session && (
        <View style={s.liveRow}>
          <View
            style={[
              s.dot,
              { backgroundColor: fresh ? colors.accent : colors.caption },
            ]}
          />
          <Text accessibilityLiveRegion="polite" style={[s.note, muted]}>
            {session.phase === 'paused'
              ? 'Paused · last reported measurements'
              : session.phase === 'finished'
              ? 'Last received session values'
              : fresh
              ? 'Receiving band measurements'
              : session.telemetryAt
              ? 'Waiting for a fresh band measurement'
              : 'Waiting for the first band measurements'}
          </Text>
        </View>
      )}
      {screen}
      {live && session?.telemetryAt && (
        <Text style={[s.note, muted]}>
          Last band measurement ·{' '}
          {new Date(session.telemetryAt).toLocaleTimeString()}
        </Text>
      )}
      {live && session?.gpsDistanceMeters !== undefined && (
        <Text style={[s.note, muted]}>
          Live distance and speed use your phone’s GPS. The saved band route
          syncs after the workout.
        </Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  panel: { gap: 12, width: '100%' },
  section: { fontSize: 11, letterSpacing: 1.5, fontWeight: '700' },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderWidth: 1,
    borderRadius: 20,
    padding: 14,
    gap: 14,
  },
  reading: { flexGrow: 1, flexBasis: 105, gap: 4, minWidth: 0 },
  primary: { flexGrow: 2 },
  label: { fontSize: 12, lineHeight: 18 },
  unit: { fontSize: 11, lineHeight: 16 },
  value: { fontSize: 27, fontWeight: '700', fontVariant: ['tabular-nums'] },
  large: { fontSize: 47 },
  clock: { fontSize: 23, fontWeight: '600', fontVariant: ['tabular-nums'] },
  largeClock: { fontSize: 34 },
  note: { fontSize: 12, lineHeight: 19, flexShrink: 1 },
  speedStage: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 20,
    borderWidth: 1,
    borderRadius: 24,
    gap: 16,
  },
  treadmill: { borderRadius: 18, borderBottomWidth: 5, padding: 20, gap: 16 },
  ride: { borderWidth: 3, borderRadius: 40, padding: 26, alignItems: 'center' },
  trail: { borderLeftWidth: 4, paddingLeft: 18, gap: 18 },
  practice: {
    padding: 28,
    borderRadius: 80,
    borderWidth: 2,
    alignItems: 'center',
  },
  strength: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderWidth: 1,
    borderRadius: 20,
    padding: 18,
    gap: 12,
  },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
