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
  heartPointAtPosition,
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
  const [showRecords, setShowRecords] = useState(false);
  const latest = data.points.at(-1);
  const windowStart = Number(data.monitoring?.currentStartMinute);
  const windowEnd = Number(data.monitoring?.currentEndMinute);
  const visible = data.points;
  const [selectedAt, setSelectedAt] = useState<number>();
  const [chartWidth, setChartWidth] = useState(0);
  const widthRef = useRef(0);
  const touchStart = useRef({ x: 0, y: 0 });
  const selected = visible.find(point => point.at === selectedAt) ?? latest;
  const selectedIndex = selected ? visible.indexOf(selected) : 0;
  const selectPoint = useCallback(
    (x: number) => {
      const point = heartPointAtPosition(data.points, x, widthRef.current);
      if (point) setSelectedAt(point.at);
    },
    [data.points],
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
  const span =
    visible.length > 1 ? visible[visible.length - 1].at - visible[0].at : 0;
  const xFor = (at: number) =>
    span > 0
      ? 8 + ((at - visible[0].at) / span) * Math.max(0, chartWidth - 16)
      : chartWidth / 2;
  const ceiling = Math.max(120, ...visible.map(point => point.bpm));
  const barWidth = Math.min(
    10,
    Math.max(1.5, (chartWidth / Math.max(1, visible.length)) * 0.65),
  );
  const min = data.points.length
    ? Math.min(...data.points.map(point => point.bpm))
    : undefined;
  const max = data.points.length
    ? Math.max(...data.points.map(point => point.bpm))
    : undefined;
  const average = data.points.length
    ? Math.round(
        data.points.reduce((total, point) => total + point.bpm, 0) /
          data.points.length,
      )
    : undefined;
  const tone = tilePalette('HEART RATE', colors);
  const content = (
    <>
      <View style={s.row}>
        <Text style={[s.title, { color: colors.text }]}>
          {embedded ? 'Recorded readings' : 'Recorded heart rate'}
        </Text>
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
        <View style={s.selectedReading} testID="selected-heart-reading">
          <View style={s.reading}>
            <Text style={[s.selectedValue, { color: colors.text }]}>
              {selected.bpm}
            </Text>
            <Text style={[s.body, { color: colors.muted }]}>bpm</Text>
          </View>
          <Text
            testID="selected-heart-time"
            style={[s.body, { color: colors.caption }]}
          >
            {new Date(selected.at).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            })}
            {' · '}
            {selected.clock}
          </Text>
        </View>
      )}
      {visible.length > 0 && (
        <View style={s.chartSection}>
          <Text style={[s.caption, { color: colors.caption }]}>
            Slide across the graph to explore readings
          </Text>
          <View style={s.chartRow}>
            <View pointerEvents="none" style={s.scale}>
              <Text style={[s.axis, { color: colors.caption }]}>{ceiling}</Text>
              <Text style={[s.axis, { color: colors.caption }]}>0</Text>
            </View>
            <View
              testID="recorded-heart-chart"
              style={s.chart}
              onLayout={event => {
                widthRef.current = event.nativeEvent.layout.width;
                setChartWidth(widthRef.current);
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
              accessibilityLabel="Recorded heart rate graph"
              accessibilityHint="Slide horizontally to explore. Use the next or previous recording actions with a screen reader."
              accessibilityValue={{
                min: 0,
                max: Math.max(0, visible.length - 1),
                now: selectedIndex,
                text: selected
                  ? selected.bpm + ' bpm at ' + selected.clock
                  : 'No recorded readings',
              }}
              accessibilityActions={[
                { name: 'increment', label: 'Next recording' },
                { name: 'decrement', label: 'Previous recording' },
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
                <View
                  style={[s.chartBaseline, { backgroundColor: colors.divider }]}
                />
                {chartWidth > 0 &&
                  visible.map(point => (
                    <View
                      key={point.at}
                      style={[
                        s.bar,
                        {
                          left: xFor(point.at) - barWidth / 2,
                          width: barWidth,
                          height: Math.max(4, (point.bpm / ceiling) * 120),
                          backgroundColor: tone.accent,
                        },
                        point.at === selected?.at
                          ? s.selectedBar
                          : s.unselectedBar,
                      ]}
                    />
                  ))}
                {chartWidth > 0 && selected && (
                  <>
                    <View
                      testID="heart-chart-cursor"
                      style={[
                        s.cursor,
                        {
                          left: xFor(selected.at),
                          backgroundColor: colors.text,
                        },
                      ]}
                    />
                    <View
                      style={[
                        s.selectedDot,
                        {
                          left: xFor(selected.at) - 5,
                          bottom: (selected.bpm / ceiling) * 120 - 5,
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
            <Text style={[s.axis, { color: colors.caption }]}>
              {visible[0].clock}
            </Text>
            {visible.length > 1 && (
              <Text style={[s.axis, { color: colors.caption }]}>
                {visible[visible.length - 1].clock}
              </Text>
            )}
          </View>
        </View>
      )}
      {data.points.length > 0 ? (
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
            {data.points.length} saved records ·{' '}
            {latest
              ? new Date(latest.at).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                })
              : 'today'}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showRecords }}
            onPress={() => setShowRecords(value => !value)}
            style={[s.button, { backgroundColor: colors.secondary }]}
          >
            <Text style={[s.buttonText, { color: colors.secondaryText }]}>
              {showRecords ? 'Hide records' : 'Show records'}
            </Text>
          </Pressable>
          {showRecords &&
            data.points
              .slice(-5)
              .reverse()
              .map(point => (
                <View
                  key={point.at}
                  testID={`heart-record-row-${point.at}`}
                  style={[s.row, s.historyRow, { borderColor: colors.divider }]}
                >
                  <Text style={[s.body, { color: colors.caption }]}>
                    {point.clock}
                  </Text>
                  <Text style={[s.body, { color: colors.text }]}>
                    {point.bpm} bpm
                  </Text>
                </View>
              ))}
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
        These are saved band readings, not a live measurement. New records may
        take a few minutes to appear.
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
  },
  selectedValue: {
    fontSize: 34,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
  chartSection: { gap: 8 },
  chartRow: { flexDirection: 'row', gap: 8 },
  scale: { width: 24, justifyContent: 'space-between' },
  axis: { fontSize: 10, fontVariant: ['tabular-nums'] },
  chart: { flex: 1, height: 132, position: 'relative' },
  bar: { position: 'absolute', bottom: 0, borderRadius: 3 },
  selectedBar: { opacity: 1 },
  unselectedBar: { opacity: 0.48 },
  chartBaseline: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 1,
  },
  cursor: { position: 'absolute', top: 0, bottom: 0, width: 1, opacity: 0.65 },
  selectedDot: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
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
