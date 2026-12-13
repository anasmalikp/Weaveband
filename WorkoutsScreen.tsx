import React, { useEffect, useMemo, useState } from 'react';
import {
  AppState,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { Palette } from './theme';
import { recordTime, type DeviceRecord } from './health';
import WorkoutMotion from './WorkoutMotion';
import WorkoutRoute from './WorkoutRoute';
import { FitnessTile, cardBackground, tilePalette } from './UiGraphics';
import {
  activities,
  activityFor,
  elapsedSeconds,
  numberField,
  recordedSeconds,
  sportKey,
  workoutClock,
  workoutMetrics,
  workoutTitle,
  type SportKey,
} from './workouts';
import type { WorkoutController } from './useWorkouts';
export default function WorkoutsScreen({
  controller: c,
  colors,
  disabled,
  connected,
}: {
  controller: WorkoutController;
  colors: Palette;
  disabled: boolean;
  connected: boolean;
}) {
  const s = useMemo(() => styles(colors), [colors]);
  const [now, setNow] = useState(Date.now());
  const [foreground, setForeground] = useState(
    AppState.currentState !== 'background',
  );
  const [finish, setFinish] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  useEffect(() => {
    const l = AppState.addEventListener('change', value =>
      setForeground(value === 'active'),
    );
    return () => l.remove();
  }, []);
  useEffect(() => {
    if (!c.active || !foreground) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [c.active, foreground]);
  useEffect(() => setFinish(false), [connected]);
  const locked = disabled || !!c.working;
  const button = (
    label: string,
    action: () => unknown,
    enabled = true,
    secondary = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{
        disabled: !enabled || locked,
      }}
      disabled={!enabled || locked}
      onPress={action}
      style={[
        s.button,
        secondary && s.secondary,
        (!enabled || locked) && s.dim,
      ]}
    >
      <Text style={secondary ? s.secondaryText : s.buttonText}>{label}</Text>
    </Pressable>
  );
  const back = () => {
    c.browse();
    setFinish(false);
    setConfirmError('');
  };
  const relabelChoices = [
    'Running',
    'Cycling',
    'Walking / Cycling',
    'Outdoor walk',
    'Active Training',
    'Fitness',
  ];
  const handleConfirmOrRelabel = async (
    item: DeviceRecord,
    patch: { sportType?: string; confirmed?: boolean },
  ) => {
    setConfirming(true);
    setConfirmError('');
    try {
      await c.confirmOrRelabel(item, patch);
    } catch (e) {
      setConfirmError(e instanceof Error ? e.message : String(e));
    } finally {
      setConfirming(false);
    }
  };
  const historyCard = (item: DeviceRecord, index: number) => {
    const title = workoutTitle(item);
    const isAuto = item.source === 'auto_detected';
    const isUnconfirmed = isAuto && item.confirmed === false;
    const strain =
      typeof item.strainScore === 'number'
        ? `Strain ${item.strainScore.toFixed(1)}`
        : undefined;
    return (
      <Pressable
        key={index}
        accessibilityRole="button"
        accessibilityLabel={`Open saved ${title.toLowerCase()} ${index + 1}`}
        onPress={() => {
          setConfirmError('');
          c.openRecord(item);
        }}
        style={s.historyRow}
      >
        <View style={s.historyCopy}>
          <Text style={s.smallTitle}>{title}</Text>
          <Text style={s.caption}>
            {recordTime(item)}
            {strain ? ` · ${strain}` : ''}
            {isUnconfirmed
              ? ' · Auto-detected (tap to confirm)'
              : isAuto
              ? ' · Auto-detected'
              : ''}
          </Text>
        </View>
        <Text style={s.historyTime}>{workoutClock(recordedSeconds(item))}</Text>
        <Text style={s.arrow}>↗</Text>
      </Pressable>
    );
  };
  const history = (key?: SportKey) => {
    const list = c.history?.filter(item => !key || sportKey(item) === key);
    return (
      <View style={[s.card, cardBackground(colors)]}>
        <Text style={s.smallTitle}>
          {key ? 'Recent sessions' : 'Your saved sessions'}
        </Text>
        <Text style={s.caption}>
          {c.active
            ? 'Saved sessions sync after your active workout ends.'
            : c.working === 'history'
            ? 'Syncing your band’s workout records…'
            : list === undefined
            ? 'Pull down to update your saved sessions.'
            : `${list.length} ${
                list.length === 1 ? 'session' : 'sessions'
              } on your band`}
        </Text>
        {!!c.historyError && (
          <Text accessibilityRole="alert" style={s.errorText}>
            {c.historyError}
          </Text>
        )}
        {list?.slice(0, 30).map(historyCard)}
        {list?.length === 0 && (
          <Text style={s.body}>
            Your completed workouts will appear here after the band saves them.
          </Text>
        )}
      </View>
    );
  };
  const metricGrid = (record: DeviceRecord, live: boolean, key?: SportKey) => {
    const all = workoutMetrics(record, live);
    const focus = key
      ? activityFor(key).focus
      : ['distance', 'energy', 'heart', 'speed'];
    const shown = focus
      .map(name => all.find(metric => metric.key === name)!)
      .filter(Boolean);
    const steps = all.find(metric => metric.key === 'steps')!;
    if (
      steps &&
      (live ||
        (steps.value !== '—' &&
          key &&
          ['OUTDOOR_WALK', 'OUTDOOR_RUNNING', 'INDOOR_RUNNING', 'HIKE'].includes(
            key,
          )))
    ) {
      shown.push(steps);
    }
    const strain = all.find(metric => metric.key === 'strain');
    if (strain && (live || typeof record.strainScore === 'number')) {
      shown.push(strain);
    }
    const speedKmhNum = Number(shown.find(m => m.key === 'speed')?.value);
    const paceLabel =
      live && Number.isFinite(speedKmhNum) && speedKmhNum > 0.3
        ? (() => {
            const totalSec = Math.round(3600 / speedKmhNum);
            const mins = Math.floor(totalSec / 60);
            const secs = totalSec % 60;
            return `${mins}:${String(secs).padStart(2, '0')} /km`;
          })()
        : undefined;
    return (
      <View style={s.grid}>
        {shown.map(metric => (
          <View key={metric.key} style={s.metric}>
            <Text style={s.caption}>{metric.label}</Text>
            <Text style={s.metricValue}>{metric.value}</Text>
            <Text style={s.unit}>
              {metric.key === 'speed' && paceLabel
                ? `${metric.unit} · ${paceLabel}`
                : metric.unit}
            </Text>
          </View>
        ))}
      </View>
    );
  };
  if (c.record) {
    const key = sportKey(c.record);
    const title = workoutTitle(c.record);
    const isAuto = c.record.source === 'auto_detected';
    const isUnconfirmed = isAuto && c.record.confirmed === false;
    const strainScore =
      typeof c.record.strainScore === 'number' ? c.record.strainScore : undefined;
    return (
      <View style={s.page}>
        {button('All workouts', back, true, true)}
        <View
          style={[
            s.hero,
            cardBackground(
              colors,
              tilePalette(key ?? 'FITNESS', colors).accent,
            ),
          ]}
        >
          <Text style={s.eyebrow}>
            {isUnconfirmed
              ? 'AUTO-DETECTED · UNCONFIRMED'
              : isAuto
              ? 'AUTO-DETECTED · CONFIRMED'
              : 'SAVED SESSION'}
          </Text>
          <Text style={s.title}>{title}</Text>
          <Text style={s.caption}>
            {recordTime(c.record)}
            {strainScore !== undefined ? ` · Strain ${strainScore.toFixed(1)}` : ''}
          </Text>
          <WorkoutMotion
            kind={key ? activityFor(key).kind : 'fitness'}
            colors={colors}
            playing={false}
            size={120}
          />
          <Text style={s.timer}>{workoutClock(recordedSeconds(c.record))}</Text>
          <Text style={s.caption}>Recorded duration</Text>
        </View>
        {isAuto && (
          <View style={s.card}>
            <Text style={s.smallTitle}>
              {isUnconfirmed
                ? 'Confirm or relabel detected activity'
                : 'Relabel activity type'}
            </Text>
            <Text style={s.caption}>
              Detected from sustained heart-rate and movement blocks.
            </Text>
            {!!confirmError && (
              <Text accessibilityRole="alert" style={s.errorText}>
                {confirmError}
              </Text>
            )}
            {isUnconfirmed &&
              button(
                confirming ? 'Saving…' : `Confirm as ${title}`,
                () => handleConfirmOrRelabel(c.record!, { confirmed: true }),
                !confirming,
              )}
            <View style={s.chipRow}>
              {relabelChoices.map(label => {
                const activeLabel = title === label;
                return (
                  <Pressable
                    key={label}
                    accessibilityRole="button"
                    accessibilityLabel={`Label activity as ${label}`}
                    disabled={confirming}
                    onPress={() =>
                      handleConfirmOrRelabel(c.record!, {
                        sportType: label,
                        confirmed: true,
                      })
                    }
                    style={[
                      s.chip,
                      activeLabel && s.chipActive,
                      confirming && s.dim,
                    ]}
                  >
                    <Text
                      style={[
                        s.caption,
                        activeLabel && s.chipTextActive,
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
        {metricGrid(c.record, false, key)}
        <WorkoutRoute
          key={`${String(c.record.date)}:${String(c.record.crc)}`}
          record={c.record}
          supported={c.gpsSupported}
          colors={colors}
        />
        <View style={s.card}>
          <Text style={s.smallTitle}>Session details</Text>
          <Text style={s.body}>Started · {recordTime(c.record)}</Text>
          {numberField(c.record, 'pauseCount') !== undefined && (
            <Text style={s.body}>
              {String(c.record.pauseCount)} pauses ·{' '}
              {workoutClock(numberField(c.record, 'pauseTime'))} paused
            </Text>
          )}
          <Text style={s.caption}>
            Only measurements supplied by your band are shown.
          </Text>
        </View>
      </View>
    );
  }
  if (!c.selected)
    return (
      <View style={s.page}>
        <Text style={s.title}>Find your next move.</Text>
        <Text style={s.body}>
          Choose an activity. Your band takes it from there.
        </Text>
        <Text style={s.caption}>
          {c.gpsSupported === true
            ? 'GPS routes supported · Recorded coordinates sync with saved workouts.'
            : c.gpsSupported === false
            ? 'GPS routes unavailable on this band. Workouts still sync normally.'
            : 'GPS support unconfirmed · Sync saved workouts to check your band.'}
        </Text>
        {c.active && c.session && (
          <View style={s.activeCard}>
            <Text style={s.smallTitle}>
              {activityFor(c.session.sport).title} ·{' '}
              {c.session.phase === 'paused' ? 'Paused' : 'In progress'}
            </Text>
            {button('Return to active workout', () =>
              c.choose(c.session!.sport),
            )}
          </View>
        )}
        <View style={s.grid}>
          {activities.map((activity, index) => {
            const tone = tilePalette(activity.key, colors);
            return (
              <FitnessTile
                key={activity.key}
                kind={activity.key}
                colors={colors}
                index={index}
                accessibilityRole="button"
                accessibilityLabel={`Open ${activity.title.toLowerCase()}`}
                onPress={() => c.choose(activity.key)}
                style={s.activityCard}
              >
                <WorkoutMotion
                  kind={activity.kind}
                  colors={colors}
                  playing={false}
                  size={74}
                  accentColor={tone.accent}
                />
                <Text style={s.smallTitle} numberOfLines={2}>
                  {activity.title}
                </Text>
                <Text style={s.caption} numberOfLines={2}>
                  {activity.subtitle}
                </Text>
                <Text style={[s.arrow, { color: tone.accent }]}>
                  {'Open \u203a'}
                </Text>
              </FitnessTile>
            );
          })}
        </View>
        {!connected && (
          <Text style={s.body}>
            Connect your band to start or sync a workout.
          </Text>
        )}
        {history()}
      </View>
    );
  const activity = activityFor(c.selected);
  const session = c.session?.sport === c.selected ? c.session : undefined;
  const phase = session?.phase;
  const recording = phase === 'running' || phase === 'paused';
  const otherActive = c.active && c.session?.sport !== c.selected;
  const stateLabel =
    c.working && c.working !== 'history'
      ? 'Waiting for your band…'
      : phase === 'running'
      ? 'IN PROGRESS'
      : phase === 'paused'
      ? 'PAUSED'
      : phase === 'finished'
      ? 'WORKOUT COMPLETE'
      : 'READY WHEN YOU ARE';
  const samples = session?.samples ?? [];
  const stale = session && recording && now - session.receivedAt > 30000;
  return (
    <View style={s.page}>
      {button('All workouts', back, true, true)}
      <View
        style={[
          s.hero,
          cardBackground(colors, tilePalette(activity.key, colors).accent),
        ]}
      >
        <Text style={s.eyebrow}>
          {activity.outdoor ? 'OUTDOOR' : 'INDOOR'} · {stateLabel}
        </Text>
        <Text style={s.title}>{activity.title}</Text>
        <Text style={s.body}>{activity.subtitle}</Text>
        <WorkoutMotion
          kind={activity.kind}
          colors={colors}
          playing={foreground && (!session || phase === 'running')}
          size={150}
        />
        <Text style={s.timer}>
          {session && phase !== 'idle'
            ? workoutClock(elapsedSeconds(session, now))
            : '00:00:00'}
        </Text>
        <Text style={s.caption}>
          {phase === 'finished'
            ? 'Last received session duration'
            : 'Elapsed time'}
        </Text>
        {stale && (
          <Text style={s.caption}>
            Waiting for a fresh update from your band.
          </Text>
        )}
        {!!c.error && (
          <Text accessibilityRole="alert" style={s.errorText}>
            {c.error}
          </Text>
        )}
        {otherActive ? (
          button('Return to active workout', () => c.choose(c.session!.sport))
        ) : recording ? (
          <>
            {c.canPause &&
              button(
                phase === 'paused' ? 'Resume workout' : 'Pause workout',
                () =>
                  c.control(
                    phase === 'paused' ? 'RESUME' : 'PAUSE',
                    activity.key,
                  ),
                c.canControl,
              )}
            {button(
              'Finish workout',
              () => setFinish(true),
              c.canControl,
              true,
            )}
          </>
        ) : (
          button(
            phase === 'finished'
              ? 'Start another session'
              : `Start ${activity.title.toLowerCase()}`,
            () => c.control('START', activity.key),
            c.canControl,
          )
        )}
        {!c.canControl && (
          <Text style={s.caption}>
            {connected
              ? 'This band has not reported support for starting workouts from the app.'
              : 'Connect your band to start this activity.'}
          </Text>
        )}
      </View>
      {metricGrid(session?.data ?? {}, true, activity.key)}
      {activity.outdoor && (session?.route?.length ?? 0) > 1 && (
        <WorkoutRoute
          record={{
            gpsFormat: true,
            hasGpsInfo: true,
            route: session?.route,
          }}
          supported={true}
          colors={colors}
        />
      )}
      {activity.outdoor &&
        c.gpsSupported === true &&
        typeof session?.data.gpsSignal === 'string' && (
          <Text style={s.caption}>
            GPS · {String(session.data.gpsSignal).toLowerCase()}
          </Text>
        )}
      <View style={s.card}>
        <Text style={s.smallTitle}>Heart-rate trend</Text>
        {samples.length > 1 ? (
          <>
            <View
              style={s.chart}
              accessible
              accessibilityLabel={`${
                samples.length
              } heart-rate readings from ${Math.min(
                ...samples.map(sample => sample.bpm),
              )} to ${Math.max(
                ...samples.map(sample => sample.bpm),
              )} beats per minute`}
            >
              {samples.map((sample, i) => (
                <View
                  key={i}
                  style={[
                    s.bar,
                    {
                      height: Math.max(6, (sample.bpm / 254) * 66),
                    },
                  ]}
                />
              ))}
            </View>
            <Text style={s.caption}>
              {Math.min(...samples.map(sample => sample.bpm))}–
              {Math.max(...samples.map(sample => sample.bpm))} bpm ·{' '}
              {samples.length} band readings
            </Text>
          </>
        ) : (
          <Text style={s.body}>
            Your trend appears as the band sends heart-rate readings.
          </Text>
        )}
      </View>
      <View style={s.card}>
        <Text style={s.smallTitle}>
          {phase === 'finished' ? 'Nice work.' : 'Before you begin'}
        </Text>
        <Text style={s.body}>
          {phase === 'finished'
            ? 'These are the last values received during your session. The saved summary appears below once your band stores it.'
            : activity.hint}
        </Text>
        <Text style={s.caption}>
          Live readings come from your band. Pull down to update saved records.
          Missing values appear as —.
        </Text>
      </View>
      {history(activity.key)}
      <Modal
        transparent
        visible={finish}
        animationType="fade"
        onRequestClose={() => setFinish(false)}
      >
        <View style={s.backdrop}>
          <View style={s.dialog}>
            <Text style={s.title}>Finish this workout?</Text>
            <Text style={s.body}>
              The band will stop this session. Its final summary will be
              available after it saves the record.
            </Text>
            {button(
              'End workout',
              async () => {
                await c.control('STOP', activity.key);
                setFinish(false);
              },
              c.canControl,
            )}
            {button('Keep going', () => setFinish(false), true, true)}
          </View>
        </View>
      </Modal>
    </View>
  );
}
const styles = (c: Palette) =>
  StyleSheet.create({
    page: {
      gap: 16,
    },
    title: {
      fontSize: 24,
      fontWeight: '700',
      letterSpacing: -0.7,
      color: c.text,
    },
    body: {
      fontSize: 13,
      lineHeight: 20,
      color: c.muted,
    },
    caption: {
      fontSize: 11,
      lineHeight: 17,
      color: c.caption,
    },
    eyebrow: {
      fontSize: 9,
      letterSpacing: 1.5,
      fontWeight: '700',
      color: c.accent,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
    activityCard: {
      flexBasis: '48%',
      flexGrow: 0,
      height: 242,
      padding: 16,
      gap: 9,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    smallTitle: {
      fontSize: 15,
      fontWeight: '600',
      color: c.text,
    },
    arrow: {
      fontSize: 20,
      color: c.accent,
    },
    card: {
      padding: 18,
      gap: 12,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    activeCard: {
      padding: 18,
      gap: 12,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: c.accent,
      backgroundColor: c.secondary,
    },
    hero: {
      padding: 20,
      gap: 12,
      borderRadius: 26,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: 'stretch',
    },
    timer: {
      fontSize: 40,
      fontWeight: '600',
      letterSpacing: -1.5,
      color: c.text,
      fontVariant: ['tabular-nums'],
    },
    button: {
      padding: 15,
      minHeight: 48,
      borderRadius: 16,
      backgroundColor: c.action,
      alignItems: 'center',
    },
    buttonText: {
      fontSize: 13,
      fontWeight: '700',
      color: c.onAccent,
    },
    secondary: {
      backgroundColor: c.secondary,
      borderWidth: 1,
      borderColor: c.secondaryBorder,
    },
    secondaryText: {
      fontSize: 12,
      fontWeight: '600',
      color: c.secondaryText,
    },
    dim: {
      opacity: 0.4,
    },
    metric: {
      flexBasis: '45%',
      flexGrow: 1,
      padding: 17,
      gap: 8,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    metricValue: {
      fontSize: 28,
      fontWeight: '600',
      color: c.text,
      fontVariant: ['tabular-nums'],
    },
    unit: {
      fontSize: 11,
      color: c.caption,
    },
    historyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 16,
      borderTopWidth: 1,
      borderColor: c.divider,
    },
    historyCopy: {
      flex: 1,
      gap: 4,
    },
    historyTime: {
      fontSize: 12,
      fontWeight: '600',
      color: c.text,
      fontVariant: ['tabular-nums'],
    },
    errorText: {
      color: c.errorText,
      fontSize: 12,
      lineHeight: 19,
    },
    chipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.secondary,
    },
    chipActive: {
      borderColor: c.accent,
    },
    chipTextActive: {
      color: c.accent,
      fontWeight: '700',
    },
    chart: {
      height: 72,
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 2,
    },
    bar: {
      flex: 1,
      maxWidth: 10,
      backgroundColor: c.action,
      borderRadius: 3,
    },
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      padding: 24,
      justifyContent: 'center',
    },
    dialog: {
      padding: 24,
      gap: 18,
      backgroundColor: c.background,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 26,
    },
  });
