import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import type { Palette } from './theme';
import type { SyncStatus } from './healthSync';
import type { UploadOverview } from './rawUploadSync';
import ProgressRing from './ProgressRing';
import { FluidNumber, useFluidMotion } from './FluidMotion';

export type ReportedBandStatus = {
  connected: boolean;
  address?: string | null;
  generation?: number;
  activityLabel?: string | null;
  activityAt?: number;
};
export const BAND_BATTERY_LOW = '#EF4444';
export const BAND_BATTERY_GOOD = '#22C55E';
type Battery = {
  isPercent: boolean;
  value: number;
  powerMode: number;
  low?: boolean;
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
  battery,
  refresh,
  canRefresh = true,
  connecting = false,
  connectionError,
  retry,
  upload,
  retryUpload,
  left = 16,
  top = 10,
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
  battery?: Battery;
  refresh?: () => void;
  canRefresh?: boolean;
  connecting?: boolean;
  connectionError?: string;
  retry?: () => void;
  upload?: UploadOverview;
  retryUpload?: () => void;
  left?: number;
  top?: number;
}) {
  const [open, setOpen] = useState(false);
  const { width, height } = useWindowDimensions();
  const anchor = useRef<React.ComponentRef<typeof View>>(null);
  const [position, setPosition] = useState({ x: left, y: top + 80 });
  const motion = useFluidMotion();
  const rotation = useRef(new Animated.Value(0)).current;
  const syncing = connected && sync.phase === 'syncing';
  const percent =
    typeof sync.progress === 'number' && Number.isFinite(sync.progress)
      ? Math.round(Math.max(0, Math.min(100, sync.progress)))
      : undefined;
  const charge =
    battery?.isPercent &&
    Number.isFinite(battery.value) &&
    battery.value >= 0 &&
    battery.value <= 100
      ? battery.value
      : undefined;
  const ringColor =
    syncing || connecting
      ? colors.accent
      : connected && charge !== undefined
      ? charge <= 20
        ? BAND_BATTERY_LOW
        : BAND_BATTERY_GOOD
      : colors.inactive;
  const ringProgress = syncing
    ? (percent ?? 0) / 100
    : connected
    ? (charge ?? 0) / 100
    : 0;
  const status = !connected
    ? connection
    : measurement ||
      workout ||
      (syncing
        ? 'Syncing'
        : sync.phase === 'error'
        ? 'Sync needs attention'
        : 'Connected');
  const batteryText =
    charge !== undefined
      ? Math.round(charge) + '%'
      : battery && !battery.isPercent
      ? 'Level ' + battery.value
      : '—';
  const valueText = syncing
    ? `${name}. Connected. Syncing${
        percent === undefined ? '' : ', ' + percent + ' percent'
      }`
    : `${name}. ${status}. ${
        connected ? 'Battery' : 'Last battery'
      } ${batteryText}`;
  useEffect(() => {
    rotation.setValue(0);
    if ((!syncing && !connecting) || !motion) return;
    const animation = Animated.loop(
      Animated.timing(rotation, {
        toValue: 1,
        duration: 1400,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [syncing, connecting, motion, rotation]);
  const show = () => {
    Keyboard.dismiss();
    setOpen(true);
    const display = (x: number, y: number, _w: number, h: number) => {
      setPosition({ x, y: y + h + 10 });
    };
    if (anchor.current?.measureInWindow)
      anchor.current.measureInWindow(display);
    else display(left, top, 72, 72);
  };
  const panelWidth = Math.min(320, Math.max(0, width - 24));
  const panelLeft = Math.max(12, Math.min(position.x, width - panelWidth - 12));
  const panelTop = Math.max(12, Math.min(position.y, height - 160));
  const metric = (label: string, value: string) => (
    <View style={s.detailRow}>
      <Text style={[s.caption, { color: colors.caption }]}>{label}</Text>
      <Text style={[s.detailValue, { color: colors.text }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
  return (
    <>
      <View
        ref={anchor}
        collapsable={false}
        testID="band-floating-control"
        style={[s.anchor, { left, top }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Band status"
          accessibilityHint="Open band controls"
          accessibilityState={{ expanded: open }}
          accessibilityValue={{ text: valueText }}
          onPress={show}
          style={[
            s.button,
            { backgroundColor: colors.surface, shadowColor: colors.shadow },
          ]}
        >
          <View accessible={false} pointerEvents="none" style={s.progressInset}>
            <ProgressRing
              testID="band-status-ring"
              style={StyleSheet.absoluteFill}
              progress={ringProgress}
              ringColor={ringColor}
              trackColor={
                connected && charge !== undefined && !syncing
                  ? ringColor + '30'
                  : colors.border
              }
            />
          </View>
          {(syncing || connecting) && (
            <Animated.View
              pointerEvents="none"
              testID="band-sync-spinner"
              style={[
                StyleSheet.absoluteFill,
                {
                  transform: [
                    {
                      rotate: rotation.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0deg', '360deg'],
                      }),
                    },
                  ],
                },
              ]}
            >
              <ProgressRing
                style={StyleSheet.absoluteFill}
                progress={0.23}
                ringColor={colors.accent}
                trackColor="transparent"
                animate={false}
              />
            </Animated.View>
          )}
          <View
            accessible={false}
            pointerEvents="none"
            style={[s.logo, { backgroundColor: colors.inset }]}
          >
            <View style={s.glyph}>
              <View style={[s.strap, { borderColor: colors.text }]} />
              <View
                style={[
                  s.face,
                  { borderColor: colors.text, backgroundColor: colors.inset },
                ]}
              >
                <View
                  style={[s.faceLine, { backgroundColor: colors.accent }]}
                />
                <View style={[s.faceDot, { backgroundColor: colors.text }]} />
              </View>
            </View>
          </View>
          {(syncing
            ? percent !== undefined
            : connected && charge !== undefined) && (
            <View
              pointerEvents="none"
              style={[
                s.badge,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <FluidNumber
                testID={syncing ? 'band-sync-percent' : 'band-battery-percent'}
                value={syncing ? percent : charge}
                format={value => Math.round(value) + '%'}
                style={[s.badgeText, { color: colors.text }]}
              />
            </View>
          )}
          {(connectionError || (connected && sync.phase === 'error')) && (
            <View
              pointerEvents="none"
              testID="band-sync-error-dot"
              style={[
                s.errorDot,
                {
                  backgroundColor: colors.errorText,
                  borderColor: colors.surface,
                },
              ]}
            />
          )}
        </Pressable>
        {syncing && (
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Band sync progress"
            accessibilityValue={
              percent === undefined
                ? undefined
                : { min: 0, max: 100, now: percent }
            }
            style={s.accessibleProgress}
          />
        )}
      </View>
      <Modal
        visible={open}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={s.modal}>
          <Pressable
            accessible={false}
            onPress={() => setOpen(false)}
            style={[StyleSheet.absoluteFill, s.backdrop]}
          />
          <View
            testID="band-floating-panel"
            accessibilityViewIsModal
            style={[
              s.panel,
              {
                left: panelLeft,
                top: panelTop,
                width: panelWidth,
                maxHeight: Math.max(0, height - panelTop - 16),
                backgroundColor: colors.surface,
                borderColor: colors.border,
                shadowColor: colors.shadow,
              },
            ]}
          >
            <ScrollView
              style={s.panelScroll}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={s.panelContent}
            >
              <View style={s.panelHeader}>
                <View style={s.identity}>
                  <Text
                    style={[s.name, { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {name}
                  </Text>
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[s.caption, { color: colors.caption }]}
                  >
                    {status}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close band panel"
                  onPress={() => setOpen(false)}
                  style={s.close}
                >
                  <Text style={[s.closeText, { color: colors.caption }]}>
                    ×
                  </Text>
                </Pressable>
              </View>
              {metric(
                connected ? 'Battery' : 'Last battery',
                batteryText +
                  (connected && battery?.powerMode === 1 ? ' · Charging' : ''),
              )}
              {metric('Last sync', updated ?? '—')}
              {upload && (
                <View style={s.syncDetail}>
                  <Text style={[s.caption, { color: colors.caption }]}>
                    Band sync ·{' '}
                    {syncing
                      ? 'Transferring'
                      : sync.phase === 'success'
                      ? 'Complete'
                      : connected
                      ? 'Ready'
                      : 'Offline'}
                  </Text>
                  <Text
                    testID="band-upload-status"
                    accessibilityLiveRegion="polite"
                    style={[s.caption, { color: colors.caption }]}
                  >
                    Upload · {upload.message}
                  </Text>
                  {upload.records.pending > 0 && (
                    <Text
                      testID="wellness-upload-count"
                      style={[s.caption, { color: colors.caption }]}
                    >
                      {upload.records.pending.toLocaleString()} wellness records
                      pending
                    </Text>
                  )}
                  {upload.batches.pending > 0 && (
                    <Text
                      testID="history-upload-count"
                      style={[s.caption, { color: colors.caption }]}
                    >
                      {upload.batches.pending.toLocaleString()} history{' '}
                      {upload.batches.pending === 1 ? 'batch' : 'batches'}{' '}
                      pending
                    </Text>
                  )}
                  {(upload.records.state === 'error' ||
                    upload.records.state === 'offline') && (
                    <Text
                      testID="wellness-upload-error"
                      accessibilityRole="alert"
                      style={[s.caption, { color: colors.errorText }]}
                    >
                      {upload.records.message}
                    </Text>
                  )}
                  {(upload.batches.state === 'error' ||
                    upload.batches.state === 'offline') && (
                    <Text
                      testID="history-upload-error"
                      accessibilityRole="alert"
                      style={[s.caption, { color: colors.errorText }]}
                    >
                      {upload.batches.message}
                    </Text>
                  )}
                  {retryUpload &&
                    (upload.state === 'offline' ||
                      upload.state === 'error' ||
                      ((upload.records.pending > 0 ||
                        upload.batches.pending > 0) &&
                        upload.state === 'idle')) && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Retry upload"
                        onPress={retryUpload}
                        style={[
                          s.actionButton,
                          { backgroundColor: colors.secondary },
                        ]}
                      >
                        <Text
                          style={[
                            s.actionText,
                            { color: colors.secondaryText },
                          ]}
                        >
                          Retry upload
                        </Text>
                      </Pressable>
                    )}
                </View>
              )}
              {syncing && (
                <View style={s.syncDetail}>
                  <Text style={[s.detailValue, { color: colors.accent }]}>
                    {percent === undefined
                      ? 'Syncing…'
                      : `Syncing · ${percent}%`}
                  </Text>
                  {!!sync.message && (
                    <Text
                      style={[s.caption, { color: colors.caption }]}
                      numberOfLines={2}
                    >
                      {sync.message}
                    </Text>
                  )}
                </View>
              )}
              {!!connectionError && (
                <Text
                  accessibilityRole="alert"
                  style={[s.caption, { color: colors.errorText }]}
                >
                  {connectionError}
                </Text>
              )}
              {connected && sync.phase === 'error' && (
                <Text
                  accessibilityRole="alert"
                  style={[s.caption, { color: colors.errorText }]}
                >
                  {sync.message}
                </Text>
              )}
              {connected &&
                !!report?.activityLabel &&
                !measurement &&
                !workout && (
                  <View style={s.syncDetail}>
                    <Text style={[s.caption, { color: colors.caption }]}>
                      Last report
                      {report.activityAt
                        ? ' · ' +
                          new Date(report.activityAt).toLocaleString(
                            undefined,
                            {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            },
                          )
                        : ''}
                    </Text>
                    <Text
                      style={[s.caption, { color: colors.caption }]}
                      numberOfLines={2}
                    >
                      {report.activityLabel}
                    </Text>
                  </View>
                )}
              <View style={[s.actions, { borderTopColor: colors.border }]}>
                {!!retry && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Retry connection"
                    onPress={() => {
                      setOpen(false);
                      retry();
                    }}
                    style={[
                      s.actionButton,
                      { backgroundColor: colors.secondary },
                    ]}
                  >
                    <Text
                      style={[s.actionText, { color: colors.secondaryText }]}
                    >
                      Retry connection
                    </Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setOpen(false);
                    manage();
                  }}
                  style={[
                    s.actionButton,
                    { backgroundColor: colors.secondary },
                  ]}
                >
                  <Text style={[s.actionText, { color: colors.secondaryText }]}>
                    {action}
                  </Text>
                </Pressable>
                {!!refresh && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Sync band now"
                    disabled={
                      !connected ||
                      syncing ||
                      !canRefresh ||
                      !!measurement ||
                      !!workout
                    }
                    accessibilityState={{
                      disabled:
                        !connected ||
                        syncing ||
                        !canRefresh ||
                        !!measurement ||
                        !!workout,
                    }}
                    onPress={refresh}
                    style={[
                      s.actionButton,
                      (!connected ||
                        syncing ||
                        !canRefresh ||
                        !!measurement ||
                        !!workout) &&
                        s.disabled,
                    ]}
                  >
                    <Text style={[s.actionText, { color: colors.accent }]}>
                      Sync now
                    </Text>
                  </Pressable>
                )}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
const s = StyleSheet.create({
  anchor: {
    position: 'absolute',
    width: 72,
    height: 72,
    zIndex: 20,
    elevation: 12,
  },
  button: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 8,
  },
  progressInset: { position: 'absolute', top: 8, bottom: 8, left: 8, right: 8 },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: {
    width: 26,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '-12deg' }],
  },
  strap: {
    position: 'absolute',
    height: 34,
    width: 14,
    borderWidth: 2,
    borderRadius: 5,
  },
  face: {
    height: 23,
    width: 23,
    borderWidth: 2,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  faceLine: { width: 10, height: 2, borderRadius: 2 },
  faceDot: { width: 3, height: 3, borderRadius: 2 },
  badge: {
    position: 'absolute',
    right: -4,
    bottom: 0,
    minWidth: 33,
    paddingHorizontal: 5,
    paddingVertical: 3,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
  },
  badgeText: { fontSize: 10, fontWeight: '700', fontVariant: ['tabular-nums'] },
  errorDot: {
    position: 'absolute',
    top: 2,
    right: 3,
    height: 12,
    width: 12,
    borderWidth: 2,
    borderRadius: 6,
  },
  accessibleProgress: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  modal: { flex: 1 },
  backdrop: { backgroundColor: '#00000018' },
  panel: {
    position: 'absolute',
    borderRadius: 24,
    borderWidth: 1,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 20,
  },
  panelContent: { padding: 18, gap: 16 },
  panelScroll: {
    flexGrow: 0,
    flexShrink: 1,
    borderRadius: 23,
    overflow: 'hidden',
  },
  panelHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  identity: { flex: 1, minWidth: 0, gap: 4 },
  name: { fontSize: 18, fontWeight: '600' },
  caption: { fontSize: 12, lineHeight: 18 },
  close: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: { fontSize: 26 },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  detailValue: {
    color: '#000000',
    fontSize: 13,
    fontWeight: '500',
    flexShrink: 1,
  },
  syncDetail: { gap: 4 },
  actions: { borderTopWidth: 1, paddingTop: 14, gap: 4 },
  actionButton: {
    minHeight: 44,
    padding: 12,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { fontSize: 13, fontWeight: '600' },
  disabled: { opacity: 0.4 },
});
