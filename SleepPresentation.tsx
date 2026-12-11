import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Palette } from './theme';
import { FluidValue, useFluidNumber } from './FluidMotion';
import {
  formatDuration,
  formatSleepDate,
  recentSleepRecords,
  sleepPeriodData,
  sleepScore,
  sleepSegments,
  sleepWindowMinutes,
  type SleepPeriod,
  type SleepRecord,
  type SleepReport,
  type SleepStage,
} from './sleep';

const stages: { key: SleepStage; label: string; color: string }[] = [
  { key: 'awake', label: 'Awake', color: '#FF796A' },
  { key: 'rem', label: 'REM', color: '#55CFF4' },
  { key: 'light', label: 'Light', color: '#258DFF' },
  { key: 'deep', label: 'Deep', color: '#7260E8' },
];
type Props = {
  report?: SleepReport;
  connected: boolean;
  colors: Palette;
  goalMinutes?: number;
  editGoal?: () => void;
};
const emptyMessage = (report: SleepReport | undefined, connected: boolean) =>
  report
    ? 'No sleep records found for this period. Wear your band while sleeping, then sync again.'
    : connected
    ? 'Pull down to sync the sleep records on your band.'
    : 'Connect your band to see your sleep records.';

export function SleepPreview({
  report,
  connected,
  colors,
  open,
}: Props & { open: () => void }) {
  const latest = recentSleepRecords(report?.records ?? [])[0];
  const latestScore = sleepScore(latest);
  return (
    <View style={s.section}>
      <View style={s.row}>
        <Text style={[s.heading, { color: colors.text }]}>Sleep</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="View sleep details"
          onPress={open}
          style={s.detailLink}
        >
          <Text style={[s.link, { color: colors.accent }]}>View details ›</Text>
        </Pressable>
      </View>
      <Text style={[s.eyebrow, { color: colors.caption }]}>TIME ASLEEP</Text>
      <FluidValue
        style={[s.previewValue, { color: colors.text }]}
        value={latest ? formatDuration(latest.totalMinutes) : '—'}
      />
      <Text style={[s.body, { color: colors.caption }]}>
        {latest
          ? `${formatSleepDate(latest)} · ${latest.start ?? '—'} – ${
              latest.end ?? '—'
            }${latestScore ? ` · Score ${latestScore.score}/100` : ''}`
          : emptyMessage(report, connected)}
      </Text>
    </View>
  );
}

function Timeline({
  record,
  colors,
}: {
  record?: SleepRecord;
  colors: Palette;
}) {
  const segments = sleepSegments(record);
  const duration = segments.reduce((sum, segment) => sum + segment.minutes, 0);
  const start =
    record?.start && /^\d{2}:\d{2}$/.test(record.start)
      ? Number(record.start.slice(0, 2)) * 60 + Number(record.start.slice(3, 5))
      : undefined;
  const clockLabel = (offset: number) => {
    if (start === undefined) return `${Math.round(offset)}m`;
    const minute = Math.round(start + offset) % 1440;
    const hour = Math.floor(minute / 60);
    return `${hour % 12 || 12}${
      minute % 60 ? ':' + String(minute % 60).padStart(2, '0') : ''
    } ${hour < 12 ? 'AM' : 'PM'}`;
  };
  return (
    <View testID="sleep-stage-timeline" style={s.section}>
      <View
        accessible
        accessibilityLabel={
          duration
            ? `Sleep stages over ${formatDuration(duration)}. ${segments
                .map(
                  segment =>
                    `${segment.stage} ${formatDuration(segment.minutes)}`,
                )
                .join(', ')}`
            : 'Sleep-stage timeline unavailable'
        }
        style={[
          s.plot,
          { borderColor: colors.divider, backgroundColor: colors.background },
        ]}
      >
        {stages.map((stage, index) => (
          <View
            key={stage.key}
            style={[s.lane, { top: index * 58, borderColor: colors.divider }]}
          >
            <Text style={[s.laneLabel, { color: colors.caption }]}>
              {stage.label}
            </Text>
          </View>
        ))}
        {[0, 1, 2, 3, 4].map(index => (
          <View
            key={index}
            style={[
              s.gridLine,
              { left: `${index * 25}%`, borderColor: colors.divider },
            ]}
          />
        ))}
        {segments.map((segment, index) => {
          const lane = stages.findIndex(stage => stage.key === segment.stage);
          const previous = segments[index - 1];
          const previousLane = previous
            ? stages.findIndex(stage => stage.key === previous.stage)
            : lane;
          const tone = stages[lane].color;
          return (
            <React.Fragment key={segment.start}>
              {previous && (
                <View
                  style={[
                    s.bridge,
                    {
                      left: `${(segment.start / duration) * 100}%`,
                      top: Math.min(lane, previousLane) * 58 + 37,
                      height: Math.abs(lane - previousLane) * 58,
                      backgroundColor: tone + '40',
                    },
                  ]}
                />
              )}
              <View
                testID={`sleep-stage-${segment.stage}`}
                style={[
                  s.stageBlock,
                  {
                    left: `${(segment.start / duration) * 100}%`,
                    width: `${(segment.minutes / duration) * 100}%`,
                    top: lane * 58 + 25,
                    backgroundColor: tone,
                    borderColor: tone + '55',
                  },
                ]}
              />
            </React.Fragment>
          );
        })}
        {!duration && (
          <View style={s.chartEmpty}>
            <Text style={[s.emptyText, { color: colors.caption }]}>
              Stage timeline not reported by your band
            </Text>
          </View>
        )}
      </View>
      {duration > 0 && (
        <View style={s.row}>
          {[0, 1, 2, 3, 4].map(index => (
            <Text key={index} style={[s.tick, { color: colors.caption }]}>
              {clockLabel((duration * index) / 4)}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

export default function SleepPresentation({
  report,
  connected,
  colors,
  goalMinutes,
  editGoal,
}: Props) {
  const [period, setPeriod] = useState<SleepPeriod>('D');
  const [selectedId, setSelectedId] = useState<string>();
  const [showInfo, setShowInfo] = useState(false);
  const recent = recentSleepRecords(report?.records ?? []);
  const selected = recent.find(record => record.id === selectedId) ?? recent[0];
  const buckets = sleepPeriodData(recent, period);
  const sessions = buckets.flatMap(bucket => bucket.sessions);
  const days = new Set(sessions.map(record => record.date)).size;
  const windows = sessions.map(sleepWindowMinutes);
  const inBed =
    period === 'D'
      ? sleepWindowMinutes(selected)
      : days && windows.every(value => value !== undefined)
      ? windows.reduce<number>((sum, value) => sum + value!, 0) / days
      : undefined;
  const asleep =
    period === 'D'
      ? selected?.totalMinutes
      : days
      ? sessions.reduce((sum, record) => sum + record.totalMinutes, 0) / days
      : undefined;
  const segments = sleepSegments(selected);
  const activeScore =
    period === 'D'
      ? sleepScore(selected, goalMinutes)
      : (() => {
          const scored = sessions
            .map(item => sleepScore(item, goalMinutes)?.score)
            .filter((v): v is number => v !== undefined);
          if (!scored.length) return undefined;
          const avg = Math.round(
            scored.reduce((sum, v) => sum + v, 0) / scored.length,
          );
          const label =
            avg >= 85
              ? 'Optimal'
              : avg >= 70
              ? 'Good'
              : avg >= 50
              ? 'Fair'
              : 'Low';
          return { score: avg, label };
        })();
  const totals = stages.map(stage => {
    const minutes = segments
      .filter(segment => segment.stage === stage.key)
      .reduce((sum, segment) => sum + segment.minutes, 0);
    const fallback =
      stage.key === 'deep'
        ? selected?.deepMinutes
        : stage.key === 'light'
        ? selected?.lightMinutes
        : stage.key === 'awake'
        ? selected?.awakeMinutes
        : undefined;
    const value = segments.length
      ? stage.key === 'rem' && selected?.stageSeconds === 300
        ? undefined
        : minutes
      : fallback;
    return { ...stage, value };
  });
  const range =
    period === 'D'
      ? selected
        ? formatSleepDate(selected)
        : 'Your sleep summary'
      : buckets.length
      ? `${buckets[0].key} – ${buckets.at(-1)!.key}`
      : 'No synced history';
  const max = Math.max(480, ...buckets.map(bucket => bucket.minutes ?? 0));
  return (
    <View style={s.page} testID="sleep-summary">
      {editGoal && (
        <View style={s.row}>
          <Text style={[s.body, { color: colors.caption }]}>
            {goalMinutes
              ? `Sleep goal · ${formatDuration(goalMinutes)}`
              : 'Set your sleep goal'}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit sleep goal"
            onPress={editGoal}
            style={s.detailLink}
          >
            <Text style={[s.link, { color: colors.accent }]}>Edit goal ›</Text>
          </Pressable>
        </View>
      )}
      <View
        accessibilityRole="tablist"
        style={[s.periods, { backgroundColor: colors.secondary }]}
      >
        {(['D', 'W'] as SleepPeriod[]).map(value => (
          <Pressable
            key={value}
            accessibilityRole="tab"
            accessibilityLabel={`Sleep ${value === 'D' ? 'day' : 'week'}`}
            accessibilityState={{ selected: period === value }}
            onPress={() => setPeriod(value)}
            style={[
              s.period,
              period === value && { backgroundColor: colors.inputBorder },
            ]}
          >
            <Text style={[s.periodText, { color: colors.text }]}>
              {value === 'D' ? 'Day' : 'Week'}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={s.row}>
        <View style={s.stat}>
          <Text style={[s.eyebrow, { color: colors.caption }]}>
            {period === 'D' ? 'TIME IN BED' : 'AVG. TIME IN BED'}
          </Text>
          <Duration value={inBed} colors={colors} />
        </View>
        <View style={s.stat}>
          <Text style={[s.eyebrow, { color: colors.caption }]}>
            {period === 'D' ? 'TIME ASLEEP' : 'AVG. TIME ASLEEP'}
          </Text>
          <Duration value={asleep} colors={colors} />
        </View>
        <View style={s.stat} testID="sleep-score-stat">
          <Text style={[s.eyebrow, { color: colors.caption }]}>
            {period === 'D' ? 'SLEEP SCORE' : 'AVG. SCORE'}
          </Text>
          <Text style={[s.duration, { color: colors.accent }]}>
            {activeScore ? `${activeScore.score}` : '—'}
            {activeScore && (
              <Text style={[s.unit, { color: colors.caption }]}>/100</Text>
            )}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="About sleep data"
          accessibilityState={{ expanded: showInfo }}
          onPress={() => setShowInfo(value => !value)}
          style={s.infoButton}
        >
          <Text style={[s.info, { color: colors.accent }]}>ⓘ</Text>
        </Pressable>
      </View>
      <Text style={[s.body, { color: colors.caption }]}>{range}</Text>
      {showInfo && (
        <Text style={[s.body, { color: colors.muted }]}>
          Time in bed uses the band’s recorded start-to-end window. Light is the
          light-sleep stage reported by your band. Awake includes reported
          restless time. Missing REM or stage sequences are not estimated.
          Period averages include only dates with synced records.
        </Text>
      )}
      {period === 'D' ? (
        <>
          <Timeline record={selected} colors={colors} />
          {selected && (
            <>
              <View style={[s.window, { borderColor: colors.divider }]}>
                <Text style={[s.body, { color: colors.caption }]}>
                  Sleep window
                </Text>
                <Text style={[s.body, { color: colors.text }]}>
                  {selected.start ?? '—'} – {selected.end ?? '—'}
                </Text>
              </View>
              <View style={s.stageTotals}>
                {totals.map(stage => (
                  <View
                    key={stage.key}
                    style={[s.stageStat, { backgroundColor: colors.surface }]}
                  >
                    <View style={s.stageLabel}>
                      <View style={[s.dot, { backgroundColor: stage.color }]} />
                      <Text style={[s.body, { color: colors.caption }]}>
                        {stage.label}
                      </Text>
                    </View>
                    <Text style={[s.stageValue, { color: colors.text }]}>
                      {stage.value === undefined
                        ? 'Not reported'
                        : formatDuration(stage.value)}
                    </Text>
                  </View>
                ))}
              </View>
              <View style={s.row}>
                <Text style={[s.body, { color: colors.caption }]}>
                  {selected.wakeCount} awakenings
                </Text>
                {selected.quality >= 1 && selected.quality <= 5 && (
                  <Text style={[s.body, { color: colors.caption }]}>
                    {`Band quality ${selected.quality}/5`}
                  </Text>
                )}
              </View>
            </>
          )}
        </>
      ) : (
        <>
          <View
            style={[s.historyChart, { borderColor: colors.divider }]}
            testID="sleep-period-chart"
          >
            <Text style={[s.eyebrow, { color: colors.caption }]}>
              TOTAL SLEEP PER DAY
            </Text>
            <View style={s.barArea}>
              {buckets.map(bucket => (
                <View
                  key={bucket.key}
                  style={s.barColumn}
                  accessible
                  accessibilityLabel={`${bucket.key}: ${
                    bucket.minutes === undefined
                      ? 'No synced data'
                      : formatDuration(bucket.minutes)
                  }`}
                >
                  <View style={s.barSpace}>
                    {bucket.minutes !== undefined ? (
                      <View
                        style={[
                          s.historyBar,
                          {
                            height: `${Math.max(
                              2,
                              (bucket.minutes / max) * 100,
                            )}%`,
                          },
                        ]}
                      />
                    ) : (
                      <View
                        style={[
                          s.missingBar,
                          { backgroundColor: colors.divider },
                        ]}
                      />
                    )}
                  </View>
                  <Text style={[s.tick, { color: colors.caption }]}>
                    {bucket.label}
                  </Text>
                </View>
              ))}
            </View>
          </View>
          <Text style={[s.body, { color: colors.caption }]}>
            {days
              ? `${days} recorded ${
                  days === 1 ? 'day' : 'days'
                }. Gaps have no synced data.`
              : 'No synced sleep records in this period.'}{' '}
            Your band supplied up to {report?.days ?? 0} days of history.
          </Text>
        </>
      )}
      {!selected && (
        <Text style={[s.body, { color: colors.muted }]}>
          {emptyMessage(report, connected)}
        </Text>
      )}
      {!!recent.length && (
        <View style={s.section}>
          <Text style={[s.heading, { color: colors.text }]}>
            Sleep sessions
          </Text>
          {recent.map(record => (
            <Pressable
              key={record.id}
              accessibilityRole="button"
              accessibilityLabel={`View sleep session on ${record.date} from ${
                record.start ?? 'unknown time'
              }`}
              accessibilityState={{ selected: record.id === selected?.id }}
              onPress={() => {
                setSelectedId(record.id);
                setPeriod('D');
              }}
              style={[
                s.session,
                {
                  borderColor:
                    record.id === selected?.id ? colors.accent : colors.divider,
                  backgroundColor: colors.surface,
                },
              ]}
            >
              <View style={s.stat}>
                <Text style={[s.body, { color: colors.text }]}>
                  {formatSleepDate(record)}
                </Text>
                <Text style={[s.body, { color: colors.caption }]}>
                  {record.start ?? '—'} – {record.end ?? '—'}
                </Text>
              </View>
              <View style={s.stat}>
                <Text style={[s.body, { color: colors.text }]}>
                  {formatDuration(record.totalMinutes)}
                </Text>
                {(() => {
                  const sScore = sleepScore(record, goalMinutes);
                  return sScore ? (
                    <Text style={[s.body, { color: colors.accent }]}>
                      Score {sScore.score} · {sScore.label}
                    </Text>
                  ) : null;
                })()}
              </View>
              <Text style={[s.link, { color: colors.accent }]}>›</Text>
            </Pressable>
          ))}
          {report?.truncated && (
            <Text style={[s.body, { color: colors.caption }]}>
              Showing the first 128 sessions returned by your band.
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

function Duration({ value, colors }: { value?: number; colors: Palette }) {
  const rounded =
    value === undefined ? undefined : Math.max(0, Math.round(value));
  const animated = useFluidNumber(rounded);
  return (
    <Text
      style={[s.duration, { color: colors.text }]}
      adjustsFontSizeToFit
      numberOfLines={1}
      accessibilityLabel={
        rounded === undefined ? 'Not reported' : formatDuration(rounded)
      }
    >
      {animated === undefined ? (
        '—'
      ) : (
        <>
          {Math.floor(animated / 60)}
          <Text style={[s.unit, { color: colors.caption }]}>hr </Text>
          {animated % 60}
          <Text style={[s.unit, { color: colors.caption }]}>min</Text>
        </>
      )}
    </Text>
  );
}

const s = StyleSheet.create({
  page: { gap: 20 },
  section: { gap: 12 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heading: { fontSize: 20, fontWeight: '600', letterSpacing: -0.5 },
  body: { fontSize: 12, lineHeight: 19 },
  eyebrow: { fontSize: 10, fontWeight: '600', letterSpacing: 0.6 },
  stat: { flex: 1, gap: 7 },
  previewValue: { fontSize: 34, fontWeight: '500', letterSpacing: -1.5 },
  detailLink: { minHeight: 44, justifyContent: 'center', paddingLeft: 12 },
  link: { fontSize: 14, fontWeight: '600' },
  periods: { flexDirection: 'row', padding: 4, borderRadius: 12, gap: 3 },
  period: {
    flex: 1,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
  },
  periodText: { fontSize: 14, fontWeight: '600' },
  duration: {
    fontSize: 35,
    fontWeight: '400',
    letterSpacing: -1.4,
    fontVariant: ['tabular-nums'],
  },
  unit: { fontSize: 13, letterSpacing: 0 },
  infoButton: {
    width: 32,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  info: { fontSize: 27 },
  plot: {
    height: 233,
    borderWidth: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  lane: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 58,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  laneLabel: { fontSize: 11, left: 6, top: 5 },
  gridLine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderStyle: 'dashed',
  },
  stageBlock: {
    position: 'absolute',
    height: 25,
    borderRadius: 7,
    borderWidth: 2,
  },
  bridge: { position: 'absolute', width: 3, marginLeft: -1.5, borderRadius: 2 },
  chartEmpty: { position: 'absolute', top: 85, left: 45, right: 15 },
  emptyText: { fontSize: 12, textAlign: 'center', lineHeight: 19 },
  tick: { fontSize: 9, minHeight: 15 },
  window: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: 15,
  },
  stageTotals: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stageStat: {
    flexBasis: '46%',
    flexGrow: 1,
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  stageLabel: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  stageValue: { fontSize: 17, fontWeight: '500' },
  historyChart: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 14,
    gap: 12,
  },
  barArea: { height: 210, flexDirection: 'row', gap: 3 },
  barColumn: { flex: 1, gap: 10, alignItems: 'center' },
  barSpace: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  historyBar: { backgroundColor: '#258DFF', borderRadius: 5 },
  missingBar: { height: 2, width: '100%' },
  session: {
    flexDirection: 'row',
    gap: 14,
    alignItems: 'center',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    minHeight: 72,
  },
});
