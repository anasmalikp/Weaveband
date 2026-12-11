import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  formatDuration,
  formatSleepDate,
  sleepScore,
  sleepSegments,
  type SleepRecord,
} from './sleep';
import type { Palette } from './theme';
import { FluidNumber } from './FluidMotion';

export default function HealthRestOverview({
  colors,
  bpm,
  pulseCaption,
  pulseReadings,
  sleep,
  openHeart,
  openSleep,
}: {
  colors: Palette;
  bpm?: number;
  pulseCaption: string;
  pulseReadings: number[];
  sleep?: SleepRecord;
  openHeart: () => void;
  openSleep: () => void;
}) {
  const dark = colors.background === '#101216';
  const rose = dark ? '#F39AAE' : '#B44464';
  const violet = dark ? '#B5A7F0' : '#7051B4';
  const cardStyle = (accent: string, pressed: boolean) => [
    s.card,
    {
      backgroundColor: colors.surface,
      backgroundImage: `linear-gradient(150deg, ${accent}12 0%, ${colors.surface} 70%)`,
      borderColor: colors.border,
      opacity: pressed ? 0.8 : 1,
      transform: [{ scale: pressed ? 0.985 : 1 }],
    },
  ];
  return (
    <View style={s.section} testID="home-health">
      <View style={s.sectionHeader}>
        <Text style={[s.sectionTitle, { color: colors.text }]}>
          Health & rest
        </Text>
        <Text style={[s.source, { color: colors.caption }]}>
          FROM YOUR BAND
        </Text>
      </View>
      <View style={s.cards}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="View heart rate details"
          accessibilityValue={{
            text:
              bpm === undefined
                ? 'No reading yet'
                : `${bpm} beats per minute. ${pulseCaption}`,
          }}
          onPress={openHeart}
          style={({ pressed }) => cardStyle(rose, pressed)}
        >
          <View style={s.cardHeader}>
            <View style={[s.iconBadge, { backgroundColor: rose + '14' }]}>
              <Image
                source={require('./assets/icons/heart.png')}
                style={[s.icon, { tintColor: rose }]}
                accessible={false}
              />
            </View>
            <Text style={[s.title, { color: colors.text }]}>Heart rate</Text>
          </View>
          <View style={s.readingBlock}>
            <Text
              style={[s.pulse, { color: colors.text }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              <FluidNumber value={bpm} />
              <Text style={[s.unit, { color: colors.caption }]}> bpm</Text>
            </Text>
            <Text
              style={[s.context, { color: colors.caption }]}
              numberOfLines={2}
            >
              {bpm === undefined ? 'No reading yet' : pulseCaption}
            </Text>
          </View>
          <View style={s.visual}>
            <PulseTrend
              values={pulseReadings}
              accent={rose}
              muted={colors.caption}
            />
          </View>
          <View style={[s.footer, { borderColor: colors.divider }]}>
            <Text style={[s.action, { color: rose }]}>Heart details</Text>
            <Text style={[s.chevron, { color: rose }]}>›</Text>
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="View latest sleep details"
          accessibilityValue={{
            text: sleep
              ? `${formatDuration(sleep.totalMinutes)}. ${formatSleepDate(
                  sleep,
                )}`
              : 'No session synced',
          }}
          onPress={openSleep}
          style={({ pressed }) => cardStyle(violet, pressed)}
        >
          <View style={s.cardHeader}>
            <View style={[s.iconBadge, { backgroundColor: violet + '14' }]}>
              <Image
                source={require('./assets/icons/moon.png')}
                style={[s.icon, { tintColor: violet }]}
                accessible={false}
              />
            </View>
            <Text style={[s.title, { color: colors.text }]}>Sleep</Text>
          </View>
          <View style={s.readingBlock}>
            <Text
              style={[s.sleepValue, { color: colors.text }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {sleep ? (
                <>
                  {Math.floor(sleep.totalMinutes / 60)}
                  <Text style={[s.unit, { color: colors.caption }]}>h </Text>
                  {sleep.totalMinutes % 60}
                  <Text style={[s.unit, { color: colors.caption }]}>m</Text>
                </>
              ) : (
                '—'
              )}
            </Text>
            <Text
              style={[s.context, { color: colors.caption }]}
              numberOfLines={2}
            >
              {sleep
                ? `${formatSleepDate(sleep)}${(() => {
                    const sc = sleepScore(sleep);
                    return sc ? ` · Score ${sc.score}` : '';
                  })()}`
                : 'No session synced'}
            </Text>
          </View>
          <View style={s.visual}>
            <SleepComposition record={sleep} colors={colors} accent={violet} />
          </View>
          <View style={[s.footer, { borderColor: colors.divider }]}>
            <Text style={[s.action, { color: violet }]}>Sleep details</Text>
            <Text style={[s.chevron, { color: violet }]}>›</Text>
          </View>
        </Pressable>
      </View>
    </View>
  );
}

function PulseTrend({
  values,
  accent,
  muted,
}: {
  values: number[];
  accent: string;
  muted: string;
}) {
  const [width, setWidth] = useState(0);
  const readings = values
    .filter(value => Number.isFinite(value) && value > 0)
    .slice(-24);
  const min = Math.min(...readings);
  const max = Math.max(...readings);
  const range = Math.max(12, max - min);
  const center = (max + min) / 2;
  const points = readings.map((value, index) => ({
    x: 2 + (index / (readings.length - 1)) * Math.max(0, width - 4),
    y: 19 - ((value - center) / range) * 28,
  }));
  if (readings.length < 2)
    return (
      <Text style={[s.context, { color: muted }]}>
        {readings.length ? 'Latest band reading' : 'Waiting for readings'}
      </Text>
    );
  return (
    <View
      style={s.trend}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={`${readings.length} recent pulse readings, ${min} to ${max} beats per minute`}
    >
      {width > 0 &&
        points.slice(1).map((point, index) => {
          const previous = points[index];
          const length = Math.hypot(point.x - previous.x, point.y - previous.y);
          return (
            <View
              key={index}
              style={[
                s.trendLine,
                {
                  backgroundColor: accent,
                  left: (point.x + previous.x) / 2 - length / 2,
                  top: (point.y + previous.y) / 2,
                  width: length,
                  transform: [
                    {
                      rotate: `${Math.atan2(
                        point.y - previous.y,
                        point.x - previous.x,
                      )}rad`,
                    },
                  ],
                },
              ]}
            />
          );
        })}
    </View>
  );
}

function SleepComposition({
  record,
  colors,
  accent,
}: {
  record?: SleepRecord;
  colors: Palette;
  accent: string;
}) {
  const rem = sleepSegments(record)
    .filter(segment => segment.stage === 'rem')
    .reduce((sum, segment) => sum + segment.minutes, 0);
  const deep = record?.deepMinutes ?? 0;
  const light = record?.lightMinutes ?? 0;
  const known = deep + light + rem;
  const unknown = Math.max(0, (record?.totalMinutes ?? 0) - known);
  if (!record || !known)
    return (
      <Text style={[s.context, { color: colors.caption }]}>
        {record ? 'Stages not reported' : 'Your next night, here'}
      </Text>
    );
  return (
    <View style={s.composition}>
      <Text style={[s.microLabel, { color: colors.caption }]}>
        Sleep composition
      </Text>
      <View
        style={s.stageBar}
        accessible
        accessibilityLabel={`Deep ${formatDuration(
          deep,
        )}, light ${formatDuration(light)}${
          rem ? `, REM ${formatDuration(rem)}` : ''
        }${unknown ? `, unclassified ${formatDuration(unknown)}` : ''}`}
      >
        {[
          { minutes: deep, color: '#7661C7' },
          { minutes: light, color: accent },
          { minutes: rem, color: '#78BCD3' },
          { minutes: unknown, color: colors.divider },
        ]
          .filter(stage => stage.minutes > 0)
          .map((stage, index) => (
            <View
              key={index}
              style={{ flex: stage.minutes, backgroundColor: stage.color }}
            />
          ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  section: { gap: 14 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitle: { fontSize: 22, fontWeight: '600', letterSpacing: -0.7 },
  source: { fontSize: 8, letterSpacing: 1 },
  cards: { flexDirection: 'row', gap: 12 },
  card: {
    flex: 1,
    minWidth: 0,
    minHeight: 244,
    padding: 18,
    borderRadius: 28,
    borderWidth: 1,
    gap: 17,
    overflow: 'hidden',
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: { width: 17, height: 17, resizeMode: 'contain' },
  title: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  readingBlock: { gap: 6 },
  pulse: {
    fontSize: 42,
    lineHeight: 52,
    fontWeight: '500',
    letterSpacing: -1.8,
    fontVariant: ['tabular-nums'],
  },
  sleepValue: {
    fontSize: 36,
    lineHeight: 52,
    fontWeight: '500',
    letterSpacing: -1.5,
    fontVariant: ['tabular-nums'],
  },
  unit: { fontSize: 12, letterSpacing: 0, fontWeight: '400' },
  context: { fontSize: 10, lineHeight: 16 },
  visual: { marginTop: 'auto', minHeight: 38, justifyContent: 'center' },
  trend: { height: 38, width: '100%' },
  trendLine: { position: 'absolute', height: 2, borderRadius: 1 },
  composition: { gap: 9 },
  microLabel: { fontSize: 9 },
  stageBar: {
    flexDirection: 'row',
    height: 7,
    gap: 2,
    borderRadius: 4,
    overflow: 'hidden',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  action: { fontSize: 10, fontWeight: '600' },
  chevron: { fontSize: 19, lineHeight: 20 },
});
