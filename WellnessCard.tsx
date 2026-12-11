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
export default function WellnessCard({
  result,
  colors,
  open,
  cached = false,
}: {
  result?: WellnessResponse;
  colors: Palette;
  open: (page: WellnessPage) => void;
  cached?: boolean;
}) {
  const [width, setWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const columns = Math.max(
    1,
    Math.min(3, Math.floor((width + 10) / (90 * Math.max(1, fontScale) + 10))),
  );
  const tileWidth = width > 0 ? (width - (columns - 1) * 10) / columns : '100%';
  return (
    <View style={s.section}>
      <Text
        accessibilityRole="header"
        style={[s.heading, { color: colors.text }]}
      >
        Daily scores
      </Text>
      {result?.day && (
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
});
