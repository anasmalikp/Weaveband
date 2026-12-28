import React, { useEffect, useMemo, useState } from 'react';
import {
  AppState,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Palette } from './theme';
import { recordTime, type DeviceRecord } from './health';
import WorkoutRoute from './WorkoutRoute';
import WorkoutActivityPanel from './WorkoutActivityPanel';
import { cardBackground, tilePalette } from './UiGraphics';
import {
  filterActivities,
  activityFor,
  numberField,
  recordedSeconds,
  sportKey,
  workoutClock,
  workoutMetrics,
  workoutTitle,
  type SportKey,
  type Activity,
} from './workouts';
import { workoutCategories } from './workoutCatalog';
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
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [visibleCount, setVisibleCount] = useState(24);
  const matches = useMemo(
    () =>
      filterActivities(c.availableActivities, query, category, c.favourites),
    [c.availableActivities, query, category, c.favourites],
  );
  useEffect(() => setVisibleCount(24), [query, category]);
  const favourites = c.availableActivities.filter(activity =>
    c.favourites.includes(activity.key),
  );
  const showPinned =
    category === 'All' && !query.trim() && favourites.length > 0;
  const browseMatches = showPinned
    ? matches.filter(activity => !c.favourites.includes(activity.key))
    : matches;
  const renderChoice = (activity: Activity) => (
    <View key={activity.key} style={s.activityCard}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${activity.title.toLowerCase()}`}
        onPress={() => c.choose(activity.key)}
        style={s.choiceContent}
      >
        <Text style={s.smallTitle} numberOfLines={2}>
          {activity.title}
        </Text>
        <Text style={s.caption}>{activity.category}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${
          c.favourites.includes(activity.key) ? 'Remove' : 'Add'
        } ${activity.title.toLowerCase()} ${
          c.favourites.includes(activity.key) ? 'from' : 'to'
        } favourites`}
        accessibilityState={{
          selected: c.favourites.includes(activity.key),
          disabled: !c.favouritesReady,
        }}
        disabled={!c.favouritesReady}
        onPress={() => c.toggleFavourite(activity.key)}
        style={s.starButton}
      >
        <Text
          style={[
            s.star,
            {
              color: c.favourites.includes(activity.key)
                ? colors.accent
                : colors.caption,
            },
          ]}
        >
          {c.favourites.includes(activity.key) ? '★' : '☆'}
        </Text>
      </Pressable>
    </View>
  );
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  useEffect(() => {
    const l = AppState.addEventListener('change', value =>
      setForeground(value === 'active'),
    );
    return () => l.remove();
  }, []);
  useEffect(() => {
    if (!c.active || !foreground || c.selected !== c.session?.sport) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [c.active, foreground, c.selected, c.session?.sport]);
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
      key &&
      ['OUTDOOR_WALK', 'OUTDOOR_RUNNING', 'INDOOR_RUNNING', 'HIKE'].includes(
        key,
      ) &&
      (live || steps.value !== '—')
    ) {
      shown.push(steps);
    }
    const strain = all.find(metric => metric.key === 'strain');
    if (strain && typeof record.strainScore === 'number') {
      shown.push(strain);
    }
    return (
      <View style={s.grid}>
        {shown.map(metric => (
          <View key={metric.key} style={s.metric}>
            <Text style={s.caption}>{metric.label}</Text>
            <Text style={s.metricValue}>{metric.value}</Text>
            <Text style={s.unit}>{metric.unit}</Text>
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
      typeof c.record.strainScore === 'number'
        ? c.record.strainScore
        : undefined;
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
            {strainScore !== undefined
              ? ` · Strain ${strainScore.toFixed(1)}`
              : ''}
          </Text>
          {!key && (
            <Text style={s.timer}>
              {workoutClock(recordedSeconds(c.record))}
            </Text>
          )}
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
                    <Text style={[s.caption, activeLabel && s.chipTextActive]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
        {key ? (
          <WorkoutActivityPanel
            sport={key}
            record={c.record}
            now={now}
            colors={colors}
          />
        ) : (
          metricGrid(c.record, false, key)
        )}
        {(!key || activityFor(key).outdoor) && (
          <WorkoutRoute
            key={`${String(c.record.date)}:${String(c.record.crc)}`}
            record={c.record}
            supported={c.gpsSupported}
            colors={colors}
          />
        )}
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
        <View style={s.searchRow}>
          <TextInput
            accessibilityLabel="Search workouts"
            placeholder="Search workouts"
            placeholderTextColor={colors.caption}
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            style={s.searchInput}
          />
          {!!query && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear workout search"
              onPress={() => setQuery('')}
              style={s.clearSearch}
            >
              <Text style={s.link}>Clear</Text>
            </Pressable>
          )}
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.categoryRow}
          keyboardShouldPersistTaps="handled"
        >
          {[
            'All',
            'Favourites',
            ...workoutCategories.filter(name =>
              c.availableActivities.some(
                activity => activity.category === name,
              ),
            ),
          ].map(name => (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityLabel={`Filter workouts: ${name}`}
              accessibilityState={{ selected: category === name }}
              onPress={() => setCategory(name)}
              style={[s.categoryChip, category === name && s.categorySelected]}
            >
              <Text style={[s.caption, category === name && s.categoryText]}>
                {name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        {!!c.favouritesError && (
          <Text accessibilityRole="alert" style={s.errorText}>
            {c.favouritesError}
          </Text>
        )}
        {showPinned && (
          <View style={s.favouriteSection}>
            <Text style={s.smallTitle}>Favourites</Text>
            <View style={s.grid}>
              {favourites.slice(0, 6).map(renderChoice)}
            </View>
            {favourites.length > 6 && (
              <Pressable
                accessibilityRole="button"
                onPress={() => setCategory('Favourites')}
              >
                <Text style={s.link}>View all favourites</Text>
              </Pressable>
            )}
          </View>
        )}
        <Text accessibilityLiveRegion="polite" style={s.caption}>
          {matches.length} {matches.length === 1 ? 'workout' : 'workouts'}
        </Text>
        <View style={s.grid}>
          {browseMatches.slice(0, visibleCount).map(renderChoice)}
        </View>
        {matches.length === 0 && (
          <View style={s.emptyPicker}>
            <Text style={s.smallTitle}>
              {category === 'Favourites'
                ? 'No favourites yet'
                : 'No workouts found'}
            </Text>
            <Text style={s.body}>
              {category === 'Favourites'
                ? 'Tap a star beside a workout to keep it here.'
                : 'Try another name or category.'}
            </Text>
          </View>
        )}
        {browseMatches.length > visibleCount &&
          button(
            'Show more workouts',
            () => setVisibleCount(value => value + 24),
            true,
            true,
          )}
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
  return (
    <View style={s.page}>
      {button('All workouts', back, true, true)}
      <View style={s.sessionHeader}>
        <Text style={s.title}>{activity.title}</Text>
        <Text style={s.body}>
          {phase === 'paused'
            ? 'Paused'
            : recording
            ? 'Workout in progress'
            : phase === 'finished'
            ? 'Session summary'
            : activity.subtitle}
        </Text>
      </View>
      {!!c.error && (
        <Text accessibilityRole="alert" style={s.errorText}>
          {c.error}
        </Text>
      )}
      <WorkoutActivityPanel
        sport={activity.key}
        session={session}
        now={now}
        colors={colors}
      />
      <View style={s.sessionControls}>
        {otherActive ? (
          button('Return to active workout', () => c.choose(c.session!.sport))
        ) : recording ? (
          <View style={s.controlRow}>
            {c.canPause && (
              <View style={s.controlSlot}>
                {button(
                  phase === 'paused' ? 'Resume workout' : 'Pause workout',
                  () =>
                    c.control(
                      phase === 'paused' ? 'RESUME' : 'PAUSE',
                      activity.key,
                    ),
                  c.canControl,
                  true,
                )}
              </View>
            )}
            <View style={s.controlSlot}>
              {button('Finish workout', () => setFinish(true), c.canControl)}
            </View>
          </View>
        ) : (
          button(
            phase === 'finished' ? 'Start another session' : 'Start workout',
            () => c.control('START', activity.key),
            c.canStartSport(activity.key),
          )
        )}
        {!c.canControl && (
          <Text style={s.caption}>
            {connected
              ? 'This band does not support starting workouts from the app.'
              : 'Connect your band to start this activity.'}
          </Text>
        )}
        {connected && c.canControl && !c.canStartSport(activity.key) && (
          <Text style={s.caption}>
            This firmware only accepts a generic fitness session from the app.
          </Text>
        )}
      </View>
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
      {phase === 'finished' && (
        <Text style={s.caption}>
          Your band’s saved summary will appear after syncing.
        </Text>
      )}
      {!recording && history(activity.key)}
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
    page: { gap: 16, width: '100%', maxWidth: 760, alignSelf: 'center' },
    sessionHeader: { paddingHorizontal: 4, paddingVertical: 8, gap: 6 },
    sessionControls: { gap: 12 },
    controlRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    controlSlot: { flexGrow: 1, flexBasis: 150, minWidth: 120 },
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
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 16,
    },
    searchInput: {
      flex: 1,
      minWidth: 0,
      color: c.text,
      fontSize: 16,
      padding: 16,
    },
    clearSearch: { padding: 12, minHeight: 44, justifyContent: 'center' },
    link: { color: c.accent, fontSize: 13, fontWeight: '600' },
    categoryRow: { gap: 8, paddingVertical: 2 },
    categoryChip: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 22,
      paddingHorizontal: 16,
      paddingVertical: 12,
      minHeight: 44,
      justifyContent: 'center',
    },
    categorySelected: { backgroundColor: c.secondary, borderColor: c.accent },
    categoryText: { color: c.accent, fontWeight: '600' },
    favouriteSection: { gap: 12 },
    emptyPicker: { gap: 8, paddingVertical: 20 },
    choiceContent: {
      flex: 1,
      minWidth: 0,
      gap: 8,
      justifyContent: 'center',
      paddingVertical: 8,
    },
    starButton: {
      minWidth: 44,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    star: { fontSize: 24 },
    activityCard: {
      flexBasis: '45%',
      flexGrow: 1,
      minWidth: 140,
      minHeight: 96,
      padding: 12,
      gap: 4,
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: 18,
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
