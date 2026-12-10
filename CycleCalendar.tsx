import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Palette } from './theme';
import type { DeviceRecord } from './health';

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function toIso(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseIso(iso: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
    ? dt
    : undefined;
}

function savedIso(item?: DeviceRecord) {
  const last = item?.menesLasterday as DeviceRecord | undefined;
  if (!last || !last.year || !last.month || !last.day) return '';
  return `${last.year}-${pad(Number(last.month))}-${pad(Number(last.day))}`;
}

type DayKind = 'period' | 'fertile' | 'none';

function dayKindAt(
  date: Date,
  anchor: Date | undefined,
  cycleLength: number,
  periodLength: number,
  ovulationOffset: number,
): { kind: DayKind; ovulation: boolean } {
  if (!anchor) return { kind: 'none', ovulation: false };
  const diff = Math.round((date.getTime() - anchor.getTime()) / 86400000);
  if (diff < 0) return { kind: 'none', ovulation: false };
  const cycleDay = diff % cycleLength;
  if (cycleDay < periodLength) return { kind: 'period', ovulation: false };
  const ovulation = cycleDay === ovulationOffset;
  const fertile =
    cycleDay >= ovulationOffset - 4 && cycleDay <= ovulationOffset + 1;
  return { kind: fertile ? 'fertile' : 'none', ovulation };
}

export default function CycleCalendar({
  item,
  colors,
  disabled,
  save,
}: {
  item?: DeviceRecord;
  colors: Palette;
  disabled: boolean;
  save: (options: DeviceRecord) => Promise<void>;
}) {
  const isDark = colors.background === '#050706';
  const s = useMemo(() => styles(colors, isDark), [colors, isDark]);
  const [enabled, setEnabled] = useState(item?.womenStatus === 'MENES');
  const [lastDate, setLastDate] = useState(
    () => savedIso(item) || toIso(new Date()),
  );
  const [periodLength, setPeriodLength] = useState(() =>
    Math.min(10, Math.max(2, Number(item?.menseLength ?? 5) || 5)),
  );
  const [cycleLength, setCycleLength] = useState(() =>
    Math.min(45, Math.max(21, Number(item?.menesInterval ?? 28) || 28)),
  );
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!item) return;
    setEnabled(item.womenStatus === 'MENES');
    const nextIso = savedIso(item);
    if (nextIso) setLastDate(nextIso);
    if (typeof item.menseLength === 'number' && item.menseLength >= 2)
      setPeriodLength(Math.min(10, item.menseLength));
    if (typeof item.menesInterval === 'number' && item.menesInterval >= 21)
      setCycleLength(Math.min(45, item.menesInterval));
  }, [item]);

  const anchor = parseIso(lastDate);
  const today = new Date();
  const todayMs = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  ).getTime();
  const todayIso = toIso(new Date(todayMs));
  const ovulationOffset = Math.max(periodLength, cycleLength - 14);

  const cycleSummary = useMemo(() => {
    if (!anchor) return undefined;
    const diff = Math.round((todayMs - anchor.getTime()) / 86400000);
    if (diff < 0) {
      return {
        phase: 'Upcoming',
        headline: `Period in ${-diff} days`,
        detail: `Starts ${anchor.toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
        })}`,
        tone: 'period' as const,
      };
    }
    const dayInCycle = (diff % cycleLength) + 1;
    const daysUntilNext = cycleLength - (diff % cycleLength);
    const nextDate = new Date(todayMs + daysUntilNext * 86400000);
    const nextLabel = nextDate.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
    if (dayInCycle <= periodLength) {
      return {
        phase: 'Menstrual phase',
        headline: `Period · Day ${dayInCycle}`,
        detail: `${periodLength - dayInCycle + 1} days remaining in window`,
        tone: 'period' as const,
      };
    }
    const cycleIdx = diff % cycleLength;
    const isFertile =
      cycleIdx >= ovulationOffset - 4 && cycleIdx <= ovulationOffset + 1;
    return {
      phase: isFertile ? 'Fertile window' : `Cycle day ${dayInCycle}`,
      headline: `Period in ${daysUntilNext} days`,
      detail: `Expected ${nextLabel} · ${cycleLength}-day cycle`,
      tone: isFertile ? ('fertile' as const) : ('neutral' as const),
    };
  }, [anchor, cycleLength, ovulationOffset, periodLength, todayMs]);

  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const rows: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    rows.push(cells.slice(i, i + 7));
  }

  const monthTitle = monthCursor.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  return (
    <View style={s.stack} testID="cycle-calendar-card">
      <View style={s.card}>
        <View style={s.row}>
          <View
            style={[
              s.phaseBadge,
              cycleSummary?.tone === 'period' && s.phaseBadgePeriod,
              cycleSummary?.tone === 'fertile' && s.phaseBadgeFertile,
            ]}
          >
            <Text
              style={[
                s.phaseBadgeText,
                cycleSummary?.tone === 'period' && s.periodAccent,
                cycleSummary?.tone === 'fertile' && s.fertileAccent,
              ]}
            >
              {cycleSummary?.phase ?? 'Cycle tracking'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Menstrual tracking"
            accessibilityState={{ checked: enabled, disabled }}
            disabled={disabled}
            onPress={() => setEnabled(prev => !prev)}
            style={[
              s.toggleTrack,
              enabled && s.toggleTrackOn,
              disabled && s.dim,
            ]}
          >
            <View style={[s.toggleThumb, enabled && s.toggleThumbOn]} />
          </Pressable>
        </View>

        {cycleSummary && (
          <View style={s.heroBlock}>
            <Text style={s.heroHeadline}>{cycleSummary.headline}</Text>
            <Text style={s.heroDetail}>{cycleSummary.detail}</Text>
          </View>
        )}

        <View style={s.monthHeader}>
          <Text style={s.monthTitle}>{monthTitle}</Text>
          <View style={s.navGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              onPress={() => setMonthCursor(new Date(year, month - 1, 1))}
              style={s.navBtn}
            >
              <Text style={s.navText}>‹</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next month"
              onPress={() => setMonthCursor(new Date(year, month + 1, 1))}
              style={s.navBtn}
            >
              <Text style={s.navText}>›</Text>
            </Pressable>
          </View>
        </View>

        <View style={s.weekRow}>
          {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, idx) => (
            <Text key={`${day}-${idx}`} style={s.weekLabel}>
              {day}
            </Text>
          ))}
        </View>

        <View style={s.calendarBody}>
          {rows.map((week, rowIdx) => (
            <View key={`wk-${rowIdx}`} style={s.weekLine}>
              {week.map((day, colIdx) => {
                if (day === null) {
                  return <View key={`empty-${rowIdx}-${colIdx}`} style={s.cellSlot} />;
                }
                const cellDate = new Date(year, month, day);
                const iso = toIso(cellDate);
                const { kind, ovulation } = dayKindAt(
                  cellDate,
                  anchor,
                  cycleLength,
                  periodLength,
                  ovulationOffset,
                );
                const prevDate = new Date(year, month, day - 1);
                const nextDate = new Date(year, month, day + 1);
                const samePrev =
                  colIdx > 0 &&
                  day > 1 &&
                  dayKindAt(
                    prevDate,
                    anchor,
                    cycleLength,
                    periodLength,
                    ovulationOffset,
                  ).kind === kind;
                const sameNext =
                  colIdx < 6 &&
                  day < daysInMonth &&
                  dayKindAt(
                    nextDate,
                    anchor,
                    cycleLength,
                    periodLength,
                    ovulationOffset,
                  ).kind === kind;

                const isStart = iso === lastDate;
                const isToday = iso === todayIso;

                return (
                  <Pressable
                    key={iso}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${iso} as last period start`}
                    onPress={() => setLastDate(iso)}
                    style={s.cellSlot}
                  >
                    {kind !== 'none' && (
                      <View
                        pointerEvents="none"
                        style={[
                          s.ribbon,
                          kind === 'period' ? s.ribbonPeriod : s.ribbonFertile,
                          !samePrev && s.ribbonCapLeft,
                          !sameNext && s.ribbonCapRight,
                        ]}
                      />
                    )}
                    <View
                      style={[
                        s.dayCircle,
                        ovulation && s.ovulationRing,
                        isStart && s.startCircle,
                      ]}
                    >
                      <Text
                        style={[
                          s.cellText,
                          kind === 'period' && s.periodDayText,
                          kind === 'fertile' && s.fertileDayText,
                          isToday && s.todayText,
                          isStart && s.startText,
                        ]}
                      >
                        {day}
                      </Text>
                      {isToday && !isStart && <View style={s.todayDot} />}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>

        <View style={s.legendRow}>
          <View style={s.legendItem}>
            <View style={[s.dot, s.dotPeriod]} />
            <Text style={s.caption}>Period</Text>
          </View>
          <View style={s.legendItem}>
            <View style={[s.dot, s.dotFertile]} />
            <Text style={s.caption}>Fertile</Text>
          </View>
          <View style={s.legendItem}>
            <View style={[s.dot, s.dotOvulation]} />
            <Text style={s.caption}>Ovulation</Text>
          </View>
        </View>
        <Text style={s.caption}>
          Tap any date to mark your last period start ({lastDate}).
        </Text>
      </View>

      <View style={s.card}>
        <Text style={s.sectionTitle}>Cycle lengths</Text>
        <View style={s.settingRow}>
          <Text style={s.muted}>Period length</Text>
          <View style={s.stepper}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Decrease period length"
              disabled={disabled}
              onPress={() => setPeriodLength(v => Math.max(2, v - 1))}
              style={s.stepBtn}
            >
              <Text style={s.stepText}>−</Text>
            </Pressable>
            <Text style={s.stepVal}>{periodLength} d</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Increase period length"
              disabled={disabled}
              onPress={() => setPeriodLength(v => Math.min(10, v + 1))}
              style={s.stepBtn}
            >
              <Text style={s.stepText}>+</Text>
            </Pressable>
          </View>
        </View>

        <View style={s.settingRow}>
          <Text style={s.muted}>Cycle length</Text>
          <View style={s.stepper}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Decrease cycle length"
              disabled={disabled}
              onPress={() => setCycleLength(v => Math.max(21, v - 1))}
              style={s.stepBtn}
            >
              <Text style={s.stepText}>−</Text>
            </Pressable>
            <Text style={s.stepVal}>{cycleLength} d</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Increase cycle length"
              disabled={disabled}
              onPress={() => setCycleLength(v => Math.min(45, v + 1))}
              style={s.stepBtn}
            >
              <Text style={s.stepText}>+</Text>
            </Pressable>
          </View>
        </View>

        {!!error && <Text style={s.error}>{error}</Text>}

        <Pressable
          accessibilityRole="button"
          disabled={disabled || saving}
          onPress={async () => {
            setError('');
            setSaving(true);
            try {
              await save({
                enabled,
                date: lastDate,
                period: periodLength,
                cycle: cycleLength,
              });
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            } finally {
              setSaving(false);
            }
          }}
          style={[s.saveBtn, (disabled || saving) && s.dim]}
        >
          <Text style={s.saveText}>
            {saving ? 'Saving…' : 'Save cycle settings'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = (c: Palette, isDark: boolean) => {
  const periodMain = isDark ? '#FF4567' : '#FF2D55';
  const fertileMain = isDark ? '#4CC3FF' : '#0EA5E9';
  return StyleSheet.create({
    stack: { gap: 14 },
    card: {
      borderRadius: 26,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      padding: 20,
      gap: 14,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    phaseBadge: {
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: 999,
      backgroundColor: c.secondary,
    },
    phaseBadgePeriod: {
      backgroundColor: isDark
        ? 'rgba(255, 69, 103, 0.18)'
        : 'rgba(255, 45, 85, 0.12)',
    },
    phaseBadgeFertile: {
      backgroundColor: isDark
        ? 'rgba(76, 195, 255, 0.18)'
        : 'rgba(14, 165, 233, 0.12)',
    },
    phaseBadgeText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.text,
      letterSpacing: 0.2,
    },
    periodAccent: { color: periodMain },
    fertileAccent: { color: fertileMain },
    heroBlock: { gap: 3 },
    heroHeadline: {
      fontSize: 26,
      fontWeight: '700',
      letterSpacing: -0.6,
      color: c.text,
    },
    heroDetail: { fontSize: 13, color: c.muted },
    monthHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 4,
    },
    monthTitle: {
      fontSize: 17,
      fontWeight: '600',
      letterSpacing: -0.3,
      color: c.text,
    },
    navGroup: { flexDirection: 'row', gap: 8 },
    navBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: c.secondary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    navText: { fontSize: 18, color: c.text, fontWeight: '600' },
    weekRow: { flexDirection: 'row', marginTop: 2 },
    weekLabel: {
      flex: 1,
      textAlign: 'center',
      fontSize: 11,
      fontWeight: '600',
      color: c.caption,
    },
    calendarBody: { gap: 6 },
    weekLine: { flexDirection: 'row' },
    cellSlot: {
      flex: 1,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    ribbon: {
      position: 'absolute',
      top: 3,
      bottom: 3,
      left: 0,
      right: 0,
    },
    ribbonPeriod: {
      backgroundColor: isDark
        ? 'rgba(255, 69, 103, 0.24)'
        : 'rgba(255, 45, 85, 0.15)',
    },
    ribbonFertile: {
      backgroundColor: isDark
        ? 'rgba(76, 195, 255, 0.20)'
        : 'rgba(14, 165, 233, 0.14)',
    },
    ribbonCapLeft: {
      borderTopLeftRadius: 999,
      borderBottomLeftRadius: 999,
      left: 3,
    },
    ribbonCapRight: {
      borderTopRightRadius: 999,
      borderBottomRightRadius: 999,
      right: 3,
    },
    dayCircle: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ovulationRing: {
      borderWidth: 1.5,
      borderColor: fertileMain,
    },
    startCircle: {
      backgroundColor: periodMain,
    },
    cellText: {
      fontSize: 14,
      fontWeight: '500',
      color: c.text,
      fontVariant: ['tabular-nums'],
    },
    periodDayText: {
      color: periodMain,
      fontWeight: '600',
    },
    fertileDayText: {
      color: fertileMain,
      fontWeight: '600',
    },
    todayText: {
      fontWeight: '700',
    },
    startText: {
      color: '#FFFFFF',
      fontWeight: '700',
    },
    todayDot: {
      width: 4,
      height: 4,
      borderRadius: 2,
      backgroundColor: c.accent,
      position: 'absolute',
      bottom: 3,
    },
    legendRow: {
      flexDirection: 'row',
      gap: 18,
      alignItems: 'center',
      paddingTop: 6,
      borderTopWidth: 1,
      borderTopColor: c.divider,
    },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    dot: { width: 9, height: 9, borderRadius: 4.5 },
    dotPeriod: { backgroundColor: periodMain },
    dotFertile: { backgroundColor: fertileMain },
    dotOvulation: {
      borderWidth: 1.5,
      borderColor: fertileMain,
      backgroundColor: 'transparent',
    },
    sectionTitle: { fontSize: 16, fontWeight: '600', color: c.text },
    settingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: c.divider,
    },
    muted: { fontSize: 14, color: c.muted },
    caption: { fontSize: 12, color: c.caption },
    error: { fontSize: 12, color: c.errorText },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    stepBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: c.secondary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepText: { fontSize: 16, fontWeight: '600', color: c.text },
    stepVal: {
      fontSize: 14,
      fontWeight: '600',
      color: c.text,
      minWidth: 36,
      textAlign: 'center',
    },
    toggleTrack: {
      width: 48,
      height: 28,
      borderRadius: 14,
      padding: 3,
      justifyContent: 'center',
      backgroundColor: c.inactive,
    },
    toggleTrackOn: { backgroundColor: periodMain },
    toggleThumb: {
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: '#FFFFFF',
    },
    toggleThumbOn: { transform: [{ translateX: 20 }] },
    saveBtn: {
      padding: 14,
      borderRadius: 16,
      backgroundColor: periodMain,
      alignItems: 'center',
      marginTop: 4,
    },
    saveText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
    dim: { opacity: 0.45 },
  });
};
