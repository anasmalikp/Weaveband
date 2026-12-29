import React, { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import ProgressRing from './ProgressRing';
import { tilePalette } from './UiGraphics';
import type { Palette } from './theme';
import type { WellnessResponse } from './wellnessProtocol';
import type { DashboardResponse } from './valdusSync';
import { FluidNumber, FluidStatus } from './FluidMotion';

export const scorePages = [
  'Readiness score',
  'Sleep score',
  'Stress score',
] as const;
export type WellnessPage = (typeof scorePages)[number];
export const isWellnessPage = (page: string): page is WellnessPage =>
  scorePages.some(item => item === page);
export function scoreInfo(page: WellnessPage, result?: WellnessResponse) {
  const metric =
    page === 'Readiness score'
      ? result?.readiness
      : page === 'Sleep score'
      ? result?.sleep
      : result?.stress;
  const raw = metric?.score;
  const score =
    typeof raw === 'number' && Number.isFinite(raw)
      ? Math.round(Math.max(0, Math.min(100, raw)))
      : null;
  return {
    score,
    status:
      metric?.status === 'calibrating'
        ? 'Learning'
        : metric?.status === 'unsupported'
        ? 'Not supported'
        : score === null
        ? 'Awaiting data'
        : page === 'Stress score' && result?.stress.label
        ? result.stress.label
        : result?.day ===
          `${new Date().getFullYear()}-${String(
            new Date().getMonth() + 1,
          ).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`
        ? 'Today'
        : 'Saved score',
  };
}
export function scoreColor(page: WellnessPage, colors: Palette) {
  return tilePalette(page, colors).accent;
}
export function ScoreRing({
  score,
  color,
  colors,
  large = false,
  size = 72,
}: {
  score: number | null;
  color: string;
  colors: Palette;
  large?: boolean;
  size?: number;
}) {
  const diameter = large ? 174 : size;
  const contentSize = large ? 132 : diameter * 0.67;
  return (
    <View style={[s.ring, { width: diameter }]} accessible={false}>
      <ProgressRing
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        progress={(score ?? 0) / 100}
        ringColor={color}
        trackColor={color + '1C'}
      />
      <View
        style={[s.ringContent, { width: contentSize, height: contentSize }]}
      >
        <FluidNumber
          value={score}
          maxFontSizeMultiplier={large ? 1.3 : 1}
          adjustsFontSizeToFit
          numberOfLines={1}
          style={[
            s.score,
            {
              fontSize: Math.round(diameter * 0.32),
              lineHeight: Math.round(diameter * 0.38),
            },
            large && s.largeScore,
            { color: colors.text },
          ]}
        />
        <Text
          maxFontSizeMultiplier={large ? 1.2 : 1}
          adjustsFontSizeToFit
          numberOfLines={1}
          style={[s.scale, large && s.largeScale, { color: colors.caption }]}
        >
          / 100
        </Text>
      </View>
    </View>
  );
}
function zoneColor(zone: DashboardResponse['recovery']['zone']) {
  if (zone === 'unknown') return '#8290A8';
  if (zone === 'green') return '#16C784';
  if (zone === 'yellow') return '#F5A623';
  return '#EA3943';
}

function fmtMins(minutes: number) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
}

export default function WellnessCard({
  result,
  dashboard,
  colors,
  open,
  openFeature,
  cached = false,
  compact = false,
}: {
  result?: WellnessResponse;
  dashboard?: DashboardResponse;
  colors: Palette;
  open: (page: WellnessPage) => void;
  openFeature?: (page: 'ECG' | 'Workouts') => void;
  cached?: boolean;
  compact?: boolean;
}) {
  const [width, setWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const columns = Math.max(
    1,
    Math.min(3, Math.floor((width + 10) / (90 * Math.max(1, fontScale) + 10))),
  );
  const tileWidth = width > 0 ? (width - (columns - 1) * 10) / columns : '100%';

  if (dashboard) {
    const recColor = zoneColor(dashboard.recovery.zone);
    const strainColor = colors.accent;
    const sleepColor = '#5E8BFF';
    const sleepPerf =
      dashboard.sleep.available === false
        ? null
        : dashboard.sleep.performancePercent ??
          (dashboard.sleep.needMinutes > 0
            ? Math.min(
                100,
                Math.round(
                  (dashboard.sleep.totalMinutes / dashboard.sleep.needMinutes) *
                    100,
                ),
              )
            : 0);
    const { hasGps, hasEcg, hasTemp } = dashboard.deviceCapabilities;

    return (
      <View style={s.section} testID="whoop-dashboard">
        {!compact && (
          <Text
            accessibilityRole="header"
            style={[s.heading, { color: colors.text }]}
          >
            Daily performance
          </Text>
        )}
        {!compact && (
          <Text style={[s.status, s.cacheCaption, { color: colors.caption }]}>
            {cached ? 'Saved summary' : 'Synced summary'} · Recovery, Strain &
            Sleep Coach
          </Text>
        )}
        {dashboard.recovery.illnessAlert && (
          <View
            testID="illness-alert-banner"
            style={[s.alertBanner, s.alertBannerTone]}
          >
            <Text style={[s.alertTitle, s.alertErrorText]}>
              Biometric anomaly detected
            </Text>
            <Text style={[s.alertBody, { color: colors.text }]}>
              {dashboard.recovery.insight}
            </Text>
          </View>
        )}
        <View
          style={s.tiles}
          onLayout={event => setWidth(event.nativeEvent.layout.width)}
        >
          <Pressable
            testID="dashboard-card-recovery"
            accessibilityRole="button"
            accessibilityLabel="Open recovery details"
            onPress={() => open('Readiness score')}
            style={({ pressed }) => [
              s.tile,
              {
                width: tileWidth,
                backgroundColor: colors.surface,
                borderColor: recColor + '40',
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Text style={[s.title, { color: recColor }]}>Recovery</Text>
            <ScoreRing
              score={dashboard.recovery.score}
              color={recColor}
              colors={colors}
              size={Math.max(
                72,
                Math.min(
                  104,
                  typeof tileWidth === 'number' ? tileWidth - 20 : 72,
                ),
              )}
            />
            <Text style={[s.status, { color: colors.caption }]}>
              {dashboard.recovery.score === null
                ? 'Building your baseline'
                : `${dashboard.recovery.zone.toUpperCase()} · HRV ${
                    dashboard.recovery.hrvMs === null
                      ? '—'
                      : Math.round(dashboard.recovery.hrvMs)
                  }${dashboard.recovery.hrvUnit === 'ms' ? ' ms' : ' index'}`}
            </Text>
          </Pressable>

          <Pressable
            testID="dashboard-card-strain"
            accessibilityRole="button"
            accessibilityLabel="Open strain details"
            onPress={() => open('Stress score')}
            style={({ pressed }) => [
              s.tile,
              {
                width: tileWidth,
                backgroundColor: colors.surface,
                borderColor: strainColor + '40',
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Text style={[s.title, { color: strainColor }]}>Strain</Text>
            <View style={[s.ring, s.strainRing]}>
              <ProgressRing
                pointerEvents="none"
                style={StyleSheet.absoluteFill}
                progress={Math.min(1, (dashboard.strain.score ?? 0) / 21)}
                ringColor={strainColor}
                trackColor={strainColor + '1C'}
              />
              <View style={s.ringContent}>
                <Text style={[s.score, { color: colors.text }]}>
                  {dashboard.strain.score?.toFixed(1) ?? '—'}
                </Text>
                <Text style={[s.scale, { color: colors.caption }]}>/ 21.0</Text>
              </View>
            </View>
            <Text style={[s.status, { color: colors.caption }]}>
              {`Target ${dashboard.strain.targetRange[0].toFixed(
                1,
              )}–${dashboard.strain.targetRange[1].toFixed(1)}`}
            </Text>
          </Pressable>

          <Pressable
            testID="dashboard-card-sleep"
            accessibilityRole="button"
            accessibilityLabel="Open sleep coach details"
            onPress={() => open('Sleep score')}
            style={({ pressed }) => [
              s.tile,
              {
                width: tileWidth,
                backgroundColor: colors.surface,
                borderColor: sleepColor + '40',
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Text style={[s.title, { color: sleepColor }]}>Sleep Coach</Text>
            <ScoreRing
              score={sleepPerf}
              color={sleepColor}
              colors={colors}
              size={Math.max(
                72,
                Math.min(
                  104,
                  typeof tileWidth === 'number' ? tileWidth - 20 : 72,
                ),
              )}
            />
            <Text style={[s.status, { color: colors.caption }]}>
              {`${fmtMins(dashboard.sleep.totalMinutes)}${
                (dashboard.sleep.sessions?.length ?? 0) > 1
                  ? ` (${dashboard.sleep.sessions!.length} sessions)`
                  : ''
              } · Bed ${dashboard.sleep.recommendedBedtime}`}
            </Text>
          </Pressable>
        </View>

        {(hasEcg || hasTemp) && (
          <Pressable
            testID="capability-card-ecg-temp"
            accessibilityRole="button"
            onPress={() =>
              hasEcg ? openFeature?.('ECG') : open('Readiness score')
            }
            style={[
              s.capCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[s.capTitle, { color: colors.text }]}>
              {hasEcg && hasTemp
                ? 'ECG & Skin Temperature'
                : hasEcg
                ? 'ECG'
                : 'Skin Temperature'}
            </Text>
            {!compact && (
              <Text style={[s.capBody, { color: colors.caption }]}>
                {hasEcg && hasTemp
                  ? 'On-demand single-lead ECG and overnight skin temperature monitoring active.'
                  : hasEcg
                  ? 'On-demand single-lead ECG capture supported.'
                  : 'Overnight skin temperature monitoring active.'}
              </Text>
            )}
          </Pressable>
        )}

        {hasGps && (
          <Pressable
            testID="capability-card-gps"
            accessibilityRole="button"
            onPress={() => openFeature?.('Workouts')}
            style={[
              s.capCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[s.capTitle, { color: colors.text }]}>
              GPS Workout Routes
            </Text>
            {!compact && (
              <Text style={[s.capBody, { color: colors.caption }]}>
                Onboard sport GPS tracking ready — open Workouts to review
                synced routes.
              </Text>
            )}
          </Pressable>
        )}
      </View>
    );
  }

  return (
    <View style={s.section}>
      {!compact && (
        <Text
          accessibilityRole="header"
          style={[s.heading, { color: colors.text }]}
        >
          Daily scores
        </Text>
      )}
      {!compact && result?.day && (
        <Text style={[s.status, s.cacheCaption, { color: colors.caption }]}>
          {cached ? 'Saved scores' : 'Updated scores'} · {result.day}
        </Text>
      )}
      <View
        style={s.tiles}
        onLayout={event => setWidth(event.nativeEvent.layout.width)}
      >
        {scorePages.map(page => {
          const info = scoreInfo(page, result),
            color = scoreColor(page, colors);
          return (
            <Pressable
              key={page}
              testID={`daily-score-${page}`}
              accessibilityRole="button"
              accessibilityLabel={`Open ${page.toLowerCase()} details`}
              accessibilityHint="Shows your score breakdown and supporting readings"
              accessibilityValue={{
                text:
                  info.score === null
                    ? 'Awaiting data'
                    : `${info.score} out of 100${
                        info.status === 'Learning' ? ', preliminary' : ''
                      }`,
              }}
              onPress={() => open(page)}
              style={({ pressed }) => [
                s.tile,
                {
                  width: tileWidth,
                  backgroundColor: colors.surface,
                  borderColor: color + '40',
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Text style={[s.title, { color }]}>
                {page.replace(' score', '')}
              </Text>
              <ScoreRing
                score={info.score}
                color={color}
                colors={colors}
                size={Math.max(
                  72,
                  Math.min(
                    104,
                    typeof tileWidth === 'number' ? tileWidth - 20 : 72,
                  ),
                )}
              />
              <FluidStatus label={info.status}>
                <Text style={[s.status, { color: colors.caption }]}>
                  {info.status}
                </Text>
              </FluidStatus>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  section: { gap: 12 },
  cacheCaption: { textAlign: 'left', minHeight: 0 },
  heading: { fontSize: 19, fontWeight: '600', letterSpacing: -0.4 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    minWidth: 0,
    minHeight: 184,
    paddingHorizontal: 8,
    paddingVertical: 16,
    borderRadius: 24,
    borderWidth: 1,
    gap: 12,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.2,
    flexShrink: 1,
    textAlign: 'center',
  },
  ring: {
    flexShrink: 0,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  score: {
    width: '100%',
    textAlign: 'center',
    includeFontPadding: false,
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.6,
  },
  largeScore: { fontSize: 60, lineHeight: 66, letterSpacing: -2.5 },
  scale: {
    width: '100%',
    textAlign: 'center',
    includeFontPadding: false,
    fontSize: 8,
    lineHeight: 10,
    fontWeight: '500',
  },
  largeScale: { fontSize: 13, lineHeight: 20 },
  status: { fontSize: 11, lineHeight: 16, textAlign: 'center', minHeight: 32 },
  alertBanner: {
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    gap: 4,
  },
  alertBannerTone: {
    backgroundColor: '#EA394318',
    borderColor: '#EA394360',
  },
  alertTitle: { fontSize: 13, fontWeight: '700' },
  alertErrorText: { color: '#EA3943' },
  alertBody: { fontSize: 12, lineHeight: 18 },
  strainRing: { width: 84 },
  capCard: {
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    gap: 4,
  },
  capTitle: { fontSize: 14, fontWeight: '600' },
  capBody: { fontSize: 12, lineHeight: 18 },
});
