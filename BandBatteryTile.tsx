import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import ProgressRing from './ProgressRing';
import { FluidNumber } from './FluidMotion';
import { batteryEstimate, type BatteryObservation } from './battery';
import type { Palette } from './theme';

export default function BandBatteryTile({
  battery,
  name,
  connected,
  colors,
}: {
  battery?: {
    isPercent: boolean;
    value: number;
    powerMode: number;
    low: boolean;
    history?: BatteryObservation[];
  };
  name: string;
  connected: boolean;
  colors: Palette;
}) {
  const estimate = batteryEstimate(battery);
  const percentage =
    battery?.isPercent &&
    Number.isFinite(battery.value) &&
    battery.value >= 0 &&
    battery.value <= 100
      ? battery.value
      : undefined;
  const charging = battery?.powerMode === 1 || battery?.powerMode === 3;
  const low = battery?.low || (percentage !== undefined && percentage <= 20);
  const accent = low && !charging ? colors.errorText : colors.action;
  const recordedAt = battery?.history?.at(-1)?.at;
  return (
    <View
      style={[
        s.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={s.row}>
        <View style={s.copy}>
          <Text style={[s.eyebrow, { color: colors.caption }]}>
            BAND BATTERY
          </Text>
          <Text style={[s.name, { color: colors.text }]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[s.status, { color: accent }]}>
            {!battery
              ? 'Awaiting a reading'
              : charging
              ? battery.powerMode === 3
                ? 'Fully charged'
                : 'Charging'
              : low
              ? 'Charge your band soon'
              : 'Ready for your day'}
          </Text>
        </View>
        <View
          style={s.ring}
          accessible
          accessibilityLabel={`Band battery ${
            percentage !== undefined
              ? percentage + ' percent'
              : battery
              ? 'level ' + battery.value
              : 'not reported'
          }`}
        >
          <ProgressRing
            style={StyleSheet.absoluteFill}
            progress={(percentage ?? 0) / 100}
            ringColor={accent}
            trackColor={colors.secondary}
          />
          <FluidNumber
            style={[s.value, { color: colors.text }]}
            value={percentage ?? battery?.value}
            format={number =>
              percentage !== undefined
                ? `${Math.round(number)}%`
                : String(Math.round(number))
            }
          />
          <Text style={[s.small, { color: colors.caption }]}>
            {percentage !== undefined
              ? charging
                ? 'charging'
                : 'remaining'
              : battery
              ? 'level'
              : 'battery'}
          </Text>
        </View>
      </View>
      <View style={[s.footer, { borderColor: colors.divider }]}>
        <Text style={[s.estimate, { color: colors.text }]}>
          {estimate.label}
        </Text>
        <Text style={[s.detail, { color: colors.caption }]}>
          {estimate.detail}
        </Text>
        <Text style={[s.small, { color: colors.caption }]}>
          {connected
            ? 'Latest band reading'
            : 'Saved reading · Band disconnected'}
          {recordedAt
            ? ` · ${new Date(recordedAt).toLocaleString([], {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}`
            : ''}
        </Text>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  card: { borderRadius: 28, borderWidth: 1, padding: 22, gap: 18 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 18,
  },
  copy: { flex: 1, gap: 8 },
  eyebrow: { fontSize: 10, letterSpacing: 1.6, fontWeight: '600' },
  name: { fontSize: 22, fontWeight: '600' },
  status: { fontSize: 12, lineHeight: 18 },
  ring: {
    width: 108,
    height: 108,
    alignItems: 'center',
    justifyContent: 'center',
  },
  value: { fontSize: 28, fontWeight: '600', fontVariant: ['tabular-nums'] },
  small: { fontSize: 10, lineHeight: 16 },
  footer: { borderTopWidth: 1, paddingTop: 16, gap: 6 },
  estimate: { fontSize: 16, fontWeight: '600' },
  detail: { fontSize: 12, lineHeight: 18 },
});
