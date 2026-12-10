import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { Palette } from './theme';
import { clock } from './health';
import {
  dailyHeartSummary,
  monitoringLabel,
  type AutomaticHeartState,
} from './heartHistory';
import { FitnessTile, tilePalette } from './UiGraphics';

export default function HeartHistoryCard({
  data,
  connected,
  colors,
  settings,
  embedded = false,
  onScrubStateChange,
}: {
  embedded?: boolean;
  onScrubStateChange?: (active: boolean) => void;
  data: AutomaticHeartState;
  connected: boolean;
  colors: Palette;
  settings: () => void;
}) {
  const {
    start,
    end,
    today,
    summary: visible,
  } = useMemo(() => dailyHeartSummary(data.points), [data.points]);
  const latest = visible.at(-1);
  const windowStart = Number(data.monitoring?.currentStartMinute);
  const windowEnd = Number(data.monitoring?.currentEndMinute);
  const [selectedAt, setSelectedAt] = useState<number>();
  const [chartWidth, setChartWidth] = useState(0);
  const [chartHeight, setChartHeight] = useState(140);
  const widthRef = useRef(0);
  const touchStart = useRef({ x: 0, y: 0 });
  const selected = visible.find(point => point.at === selectedAt) ?? latest;
  const selectedIndex = selected ? visible.indexOf(selected) : 0;
  const stepSelection = (delta: number) => {
    const point =
      visible[
        Math.max(0, Math.min(visible.length - 1, selectedIndex + delta))
      ];
    if (point) setSelectedAt(point.at);
  };
  const selectPoint = useCallback(
    (x: number) => {
      if (widthRef.current <= 16 || !visible.length) return;
      const fraction = Math.max(
        0,
        Math.min(1, (x - 8) / (widthRef.current - 16)),
      );
      const at = start + fraction * (end - start);
      const point = visible.reduce((nearest, item) =>
        Math.abs(item.at - at) < Math.abs(nearest.at - at) ? item : nearest,
      );
      if (point) setSelectedAt(point.at);
    },
    [visible, start, end],
  );
  const gesture = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, state) =>
          Math.abs(state.dx) > 4 && Math.abs(state.dx) > Math.abs(state.dy),
        onPanResponderGrant: event => {
          onScrubStateChange?.(true);
          selectPoint(event.nativeEvent.locationX);
        },
        onPanResponderMove: event => selectPoint(event.nativeEvent.locationX),
        onPanResponderRelease: () => onScrubStateChange?.(false),
        onPanResponderTerminate: () => onScrubStateChange?.(false),
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
      }),
    [onScrubStateChange, selectPoint],
  );
  useEffect(() => () => onScrubStateChange?.(false), [onScrubStateChange]);
  useEffect(() => {
    if (!data.points.length) onScrubStateChange?.(false);
  }, [data.points.length, onScrubStateChange]);
  const xFor = (at: number) =>
    10 + ((at - start) / (end - start)) * Math.max(0, chartWidth - 20);
  const ceiling = Math.max(
    120,
    Math.ceil(Math.max(0, ...today.map(point => point.bpm)) / 20) * 20,
  );
  const floor = today.length
    ? Math.max(
        0,
        Math.floor(Math.min(...today.map(point => point.bpm)) / 20) * 20 - 20,
      )
    : 40;
  const mid = Math.round((ceiling + floor) / 2);
  const plotHeight = Math.max(96, chartHeight - 16);
  const yFor = (value: number) =>
    8 + ((value - floor) / Math.max(1, ceiling - floor)) * plotHeight;
  const barWidth = Math.max(4, Math.min(12, (chartWidth - 20) / 30));
  const min = today.length
    ? Math.min(...today.map(point => point.bpm))
    : undefined;
  const max = today.length
    ? Math.max(...today.map(point => point.bpm))
    : undefined;
  const average = today.length
    ? Math.round(
        today.reduce((total, point) => total + point.bpm, 0) / today.length,
      )
    : undefined;
  const tone = tilePalette('HEART RATE', colors);
  const content = (
    <>
      <View style={s.row}>
        <Text style={[s.title, { color: colors.text }]}>Daily heart rate</Text>
        {data.syncing && <ActivityIndicator color={colors.accent} />}
      </View>
      <Text style={[s.caption, { color: colors.accent }]}>
        {connected
          ? monitoringLabel(data.monitoring)
          : 'Connect your band to sync recorded heart rate.'}
      </Text>
      {Number.isFinite(windowStart) &&
        Number.isFinite(windowEnd) &&
        windowStart >= 0 &&
        windowEnd >= 0 &&
        windowStart < 1440 &&
        windowEnd <= 1440 && (
          <Text style={[s.caption, { color: colors.caption }]}>
            Schedule: {clock(windowStart)}–{clock(windowEnd)}
          </Text>
        )}
      {selected && (
        <View
          style={[s.selectedReading, { backgroundColor: colors.inset }]}
          testID="selected-heart-reading"
        >
          <View>
            <View style={s.reading}>
              <Text style={[s.selectedValue, { color: colors.text }]}>
                {selected.bpm}
              </Text>
              <Text style={[s.body, { color: colors.muted }]}>bpm avg</Text>
            </View>
            <Text style={[s.caption, { color: colors.caption }]}>
              {selected.low === selected.high
                ? `${selected.low} bpm`
                : `${selected.low}–${selected.high} bpm`}{' '}
              · {selected.count}{' '}
              {selected.count === 1 ? 'reading' : 'readings'}
            </Text>
          </View>
          <View style={s.stepper}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous hour"
              disabled={selectedIndex <= 0}
              onPress={() => stepSelection(-1)}
              style={[
                s.stepBtn,
                { borderColor: colors.divider },
                selectedIndex <= 0 && s.unselectedBar,
              ]}
            >
              <Text style={[s.stepText, { color: colors.text }]}>‹</Text>
            </Pressable>
            <Text
              testID="selected-heart-time"
              style={[s.caption, { color: colors.caption }]}
            >
              {selected.clock}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next hour"
              disabled={selectedIndex >= visible.length - 1}
              onPress={() => stepSelection(1)}
              style={[
                s.stepBtn,
                { borderColor: colors.divider },
                selectedIndex >= visible.length - 1 && s.unselectedBar,
              ]}
            >
              <Text style={[s.stepText, { color: colors.text }]}>›</Text>
            </Pressable>
          </View>
        </View>
      )}
      {visible.length > 0 && (
        <View style={s.chartSection}>
          <Text style={[s.caption, { color: colors.caption }]}>
            Tap or slide across the graph to inspect hourly averages
          </Text>
          <View style={s.chartRow}>
            <View pointerEvents="none" style={s.scale}>
              <Text style={[s.axis, { color: colors.caption }]}>{ceiling}</Text>
              <Text style={[s.axis, { color: colors.caption }]}>{mid}</Text>
              <Text style={[s.axis, { color: colors.caption }]}>{floor}</Text>
            </View>
            <View
              testID="recorded-heart-chart"
              style={s.chart}
              onLayout={event => {
                widthRef.current = event.nativeEvent.layout.width;
                setChartWidth(widthRef.current);
                if (event.nativeEvent.layout.height > 0)
                  setChartHeight(event.nativeEvent.layout.height);
              }}
              {...gesture.panHandlers}
              onTouchStart={event => {
                touchStart.current = {
                  x: event.nativeEvent.pageX,
                  y: event.nativeEvent.pageY,
                };
              }}
              onTouchEnd={event => {
                if (
                  Math.hypot(
                    event.nativeEvent.pageX - touchStart.current.x,
                    event.nativeEvent.pageY - touchStart.current.y,
                  ) < 8
                )
                  selectPoint(event.nativeEvent.locationX);
              }}
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel="Daily heart rate summary graph"
              accessibilityHint="Slide horizontally to explore hourly ranges. Use next or previous hour with a screen reader."
              accessibilityValue={{
                min: 0,
                max: Math.max(0, visible.length - 1),
                now: selectedIndex,
                text: selected
                  ? selected.bpm +
                    ' bpm average, range ' +
                    selected.low +
                    ' to ' +
                    selected.high +
                    ', ' +
                    selected.clock
                  : 'No recorded readings',
              }}
              accessibilityActions={[
                { name: 'increment', label: 'Next hour' },
                { name: 'decrement', label: 'Previous hour' },
              ]}
              onAccessibilityAction={event => {
                const delta =
                  event.nativeEvent.actionName === 'increment'
                    ? 1
                    : event.nativeEvent.actionName === 'decrement'
                    ? -1
                    : 0;
                const point =
                  visible[
                    Math.max(
                      0,
                      Math.min(visible.length - 1, selectedIndex + delta),
                    )
                  ];
                if (point) setSelectedAt(point.at);
              }}
            >
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                {[ceiling, mid, floor].map(level => (
                  <View
                    key={level}
                    style={[
                      s.gridLine,
                      {
                        bottom: yFor(level),
                        backgroundColor: colors.divider,
                      },
                    ]}
                  />
                ))}
                {chartWidth > 0 &&
                  visible.slice(0, -1).map((point, index) => {
                    const next = visible[index + 1];
                    const x1 = xFor(point.at);
                    const y1 = yFor(point.bpm);
                    const x2 = xFor(next.at);
                    const y2 = yFor(next.bpm);
                    const length = Math.hypot(x2 - x1, y2 - y1);
                    const angle = Math.atan2(-(y2 - y1), x2 - x1);
                    return (
                      <View
                        key={`seg-${point.at}`}
                        style={[
                          s.trendSegment,
                          {
                            width: length,
                            left: (x1 + x2) / 2 - length / 2,
                            bottom: (y1 + y2) / 2 - 1,
                            backgroundColor: tone.accent,
                            transform: [{ rotate: `${angle}rad` }],
                          },
                        ]}
                      />
                    );
                  })}
                {chartWidth > 0 &&
                  visible.map(point => (
                    <React.Fragment key={point.at}>
                      <View
                        style={[
                          s.bar,
                          {
                            left: xFor(point.at) - barWidth / 2,
                            width: barWidth,
                            bottom: yFor(point.low),
                            height: Math.max(
                              6,
                              yFor(point.high) - yFor(point.low),
                            ),
                            backgroundColor: tone.accent,
                          },
                          point.at === selected?.at
                            ? s.selectedBar
                            : s.unselectedBar,
                        ]}
                      />
                      <View
                        style={[
                          s.nodeDot,
                          {
                            left: xFor(point.at) - 3.5,
                            bottom: yFor(point.bpm) - 3.5,
                            backgroundColor: tone.accent,
                          },
                        ]}
                      />
                    </React.Fragment>
                  ))}
                {chartWidth > 0 && selected && (
                  <>
                    <View
                      testID="heart-chart-cursor"
                      style={[
                        s.cursor,
                        {
                          left: xFor(selected.at) - 0.5,
                          backgroundColor: colors.text,
                        },
                      ]}
                    />
                    <View
                      style={[
                        s.selectedDot,
                        {
                          left: xFor(selected.at) - 6,
                          bottom: yFor(selected.bpm) - 6,
                          backgroundColor: tone.accent,
                          borderColor: colors.surface,
                        },
                      ]}
                    />
                  </>
                )}
              </View>
            </View>
          </View>
          <View style={s.timeAxis} pointerEvents="none">
            <Text style={[s.axis, { color: colors.caption }]}>00:00</Text>
            {['06:00', '12:00', '18:00', '24:00'].map(label => (
              <Text key={label} style={[s.axis, { color: colors.caption }]}>
                {label}
              </Text>
            ))}
          </View>
        </View>
      )}
      {today.length > 0 ? (
        <>
          <View style={s.row}>
            {[
              ['Low', min],
              ['Average', average],
              ['High', max],
            ].map(([label, value]) => (
              <View key={String(label)} style={s.stat}>
                <Text style={[s.caption, { color: colors.caption }]}>
                  {label}
                </Text>
                <Text style={[s.statValue, { color: colors.text }]}>
                  {value} bpm
                </Text>
              </View>
            ))}
          </View>
          <Text style={[s.caption, { color: colors.caption }]}>
            Hourly ranges ·{' '}
            {latest
              ? new Date(latest.at).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                })
              : 'today'}
          </Text>
          {selected && (
            <Text style={[s.caption, { color: colors.caption }]}>
              Selected hour · {selected.low}–{selected.high} bpm
            </Text>
          )}
        </>
      ) : (
        <Text style={[s.body, { color: colors.muted }]}>
          {data.syncedAt
            ? 'No saved heart-rate records returned for today.'
            : 'Pull down to sync the saved heart-rate records on your band.'}
        </Text>
      )}
      {!!data.error && (
        <Text
          accessibilityRole="alert"
          style={[s.body, { color: colors.errorText }]}
        >
          {data.error}
        </Text>
      )}
      <Text style={[s.caption, { color: colors.caption }]}>
        Each pill shows an hour’s recorded range. Slide to see its average. Gaps
        mean no synced readings. This is a summary of saved readings.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={settings}
        style={[s.button, { backgroundColor: colors.secondary }]}
      >
        <Text style={[s.buttonText, { color: colors.secondaryText }]}>
          Monitoring settings ↗
        </Text>
      </Pressable>
    </>
  );
  return embedded ? (
    <View
      testID="automatic-heart-history"
      style={[s.embedded, { borderColor: colors.divider }]}
    >
      {content}
    </View>
  ) : (
    <FitnessTile
      kind="HEART RATE"
      colors={colors}
      testID="automatic-heart-history"
      style={s.card}
    >
      {content}
    </FitnessTile>
  );
}
const s = StyleSheet.create({
  embedded: { gap: 16, paddingTop: 20, borderTopWidth: 1 },
  card: { padding: 24, gap: 16, borderRadius: 28, borderWidth: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: { fontSize: 16, fontWeight: '600' },
  caption: { fontSize: 11, lineHeight: 17 },
  body: { fontSize: 13, lineHeight: 20 },
  reading: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  latest: { fontSize: 42, fontWeight: '600', letterSpacing: -1.5 },
  selectedReading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 18,
  },
  selectedValue: {
    fontSize: 34,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
  chartSection: { gap: 8 },
  chartRow: { flexDirection: 'row', gap: 8 },
  scale: { width: 26, justifyContent: 'space-between', paddingVertical: 4 },
  axis: { fontSize: 10, fontVariant: ['tabular-nums'] },
  chart: { flex: 1, height: 148, position: 'relative' },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    opacity: 0.45,
  },
  trendSegment: {
    position: 'absolute',
    height: 2,
    borderRadius: 1,
    opacity: 0.85,
  },
  bar: { position: 'absolute', bottom: 0, borderRadius: 4 },
  nodeDot: {
    position: 'absolute',
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  selectedBar: { opacity: 0.9 },
  unselectedBar: { opacity: 0.3 },
  cursor: { position: 'absolute', top: 0, bottom: 0, width: 1, opacity: 0.55 },
  selectedDot: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  timeAxis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginLeft: 32,
  },
  stat: { gap: 6 },
  statValue: { fontSize: 15, fontWeight: '600' },
  historyRow: { paddingTop: 10, borderTopWidth: 1 },
  button: {
    minHeight: 44,
    padding: 13,
    borderRadius: 14,
    alignItems: 'center',
  },
  buttonText: { fontSize: 12, fontWeight: '600' },
});
