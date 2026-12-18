import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { Palette } from './theme';
import type { SyncStatus } from './healthSync';

export type ReportedBandStatus = {
  connected: boolean;
  address?: string | null;
  generation?: number;
  activityLabel?: string | null;
  activityAt?: number;
};

export default function BandStatusCard({
  colors,
  name,
  connected,
  connection,
  sync,
  report,
  updated,
  measurement,
  workout,
  action,
  manage,
}: {
  colors: Palette;
  name: string;
  connected: boolean;
  connection: string;
  sync: SyncStatus;
  report?: ReportedBandStatus;
  updated?: string;
  measurement?: string;
  workout?: string;
  action: string;
  manage: () => void;
}) {
  const syncing = connected && sync.phase === 'syncing';
  const percent =
    typeof sync.progress === 'number' && Number.isFinite(sync.progress)
      ? Math.round(Math.max(0, Math.min(100, sync.progress)))
      : undefined;
  const title = !connected
    ? connection
    : measurement ||
      workout ||
      (syncing
        ? 'Syncing your band'
        : sync.phase === 'error'
        ? 'Sync needs attention'
        : 'Band connected');
  return (
    <View
      testID="health-sync-status"
      style={[
        s.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={s.row}>
        <Text style={[s.eyebrow, { color: colors.caption }]}>BAND STATUS</Text>
        <View
          style={[
            s.pill,
            { backgroundColor: connected ? colors.secondary : colors.inset },
          ]}
        >
          <View
            style={[
              s.dot,
              connected ? s.onlineDot : { backgroundColor: colors.inactive },
            ]}
          />
          <Text style={[s.pillText, { color: colors.text }]}>
            {connected ? 'Connected' : connection}
          </Text>
        </View>
      </View>
      <Text style={[s.name, { color: colors.text }]}>{name}</Text>
      <View accessibilityLiveRegion="polite" style={s.row}>
        <Text style={[s.title, { color: colors.text }]}>{title}</Text>
        {syncing &&
          (percent === undefined ? (
            <ActivityIndicator color={colors.accent} />
          ) : (
            <Text
              testID="band-sync-percent"
              style={[s.percent, { color: colors.accent }]}
            >
              {percent}%
            </Text>
          ))}
      </View>
      {syncing && (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel="Band sync progress"
          accessibilityValue={
            percent === undefined
              ? undefined
              : { min: 0, max: 100, now: percent }
          }
          style={[s.track, { backgroundColor: colors.secondary }]}
        >
          <View
            style={[
              s.fill,
              { backgroundColor: colors.accent, width: `${percent ?? 0}%` },
            ]}
          />
        </View>
      )}
      <Text
        style={[
          s.body,
          { color: sync.phase === 'error' ? colors.errorText : colors.caption },
        ]}
      >
        {connected
          ? sync.message
          : 'Saved readings remain available. Connect your band to refresh.'}
      </Text>
      {connected && (
        <View style={[s.report, { borderColor: colors.border }]}>
          <Text style={[s.eyebrow, { color: colors.caption }]}>
            LAST BAND REPORT
          </Text>
          <Text style={[s.body, { color: colors.text }]}>
            {report?.activityLabel || 'No live sensor activity reported yet'}
          </Text>
          <Text style={[s.small, { color: colors.caption }]}>
            {report?.activityAt
              ? new Date(report.activityAt).toLocaleString()
              : 'Automatic recording is shown when the band reports it. Enabled settings alone do not confirm an active measurement.'}
          </Text>
        </View>
      )}
      <Text style={[s.small, { color: colors.caption }]}>
        {updated
          ? `Last successful sync · ${updated}`
          : 'No completed sync yet'}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={manage}
        style={[s.button, { backgroundColor: colors.secondary }]}
      >
        <Text style={[s.buttonText, { color: colors.secondaryText }]}>
          {action}
        </Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  onlineDot: { backgroundColor: '#32B891' },
  card: {
    padding: 18,
    borderWidth: 1,
    borderRadius: 24,
    gap: 12,
    marginBottom: 18,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    flexWrap: 'wrap',
  },
  eyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 1.4 },
  pill: {
    maxWidth: '100%',
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },
  dot: { height: 6, width: 6, borderRadius: 3 },
  pillText: { fontSize: 12, fontWeight: '600', flexShrink: 1 },
  name: { fontSize: 22, fontWeight: '700', flexShrink: 1 },
  title: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  percent: { fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  body: { fontSize: 13, lineHeight: 19 },
  small: { fontSize: 11, lineHeight: 16 },
  track: { height: 7, borderRadius: 5, overflow: 'hidden', width: '100%' },
  fill: { height: '100%', borderRadius: 5 },
  report: { paddingTop: 12, borderTopWidth: 1, gap: 5 },
  button: { padding: 12, borderRadius: 14, alignItems: 'center' },
  buttonText: { fontSize: 13, fontWeight: '600' },
});
