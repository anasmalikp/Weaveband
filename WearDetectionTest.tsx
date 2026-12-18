import React, { useEffect, useState } from 'react';
import {
  Modal,
  NativeEventEmitter,
  NativeModules,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Palette } from './theme';

type Result = {
  address: string;
  capability: string;
  liveSupport: string;
  wearState: string;
  lastWearState?: string;
  lastReportAt?: number;
  active?: boolean;
  onCount?: number;
  offCount?: number;
  transitions?: number;
  detail: string;
};
type Snapshot = { connectedAddress: string; records: Result[] };
type NativeTest = {
  getSnapshot(): Promise<Snapshot>;
  startTest(): Promise<Snapshot>;
  stopTest(): Promise<Snapshot>;
};
const bands = ['19:72:bc:c0:88:87', 'ff:47:37:4b:9c:5e'];
const capabilityLabel = (value?: string) =>
  ({
    SUPPORT: 'Supported',
    SUPPORT_OPEN: 'Supported / enabled',
    SUPPORT_CLOSE: 'Supported / disabled',
    UNSUPPORT: 'Not supported',
  }[value ?? ''] ?? 'Unknown — connect and authenticate this band');
const liveLabel = (value?: string) =>
  ({
    checking: 'Checking…',
    supported: 'Supported',
    unsupported: 'Device reported unsupported',
    no_response: 'No response — inconclusive',
    write_failed: 'Request failed — inconclusive',
    failed: 'Test failed — inconclusive',
    interrupted: 'Interrupted — inconclusive',
  }[value ?? ''] ?? 'Not tested');

export default function WearDetectionTest({
  colors,
  onClose,
}: {
  colors: Palette;
  onClose: () => void;
}) {
  const native = NativeModules.WearDetectionTest as NativeTest | undefined;
  const [snapshot, setSnapshot] = useState<Snapshot>({
    connectedAddress: '',
    records: [],
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!native) return;
    let alive = true;
    const update = (value: Snapshot) => {
      if (alive) setSnapshot(value);
    };
    const subscription = new NativeEventEmitter(
      NativeModules.WearDetectionTest,
    ).addListener('WearDetectionTestEvent', value => {
      const event = value as Snapshot;
      if (
        typeof event.connectedAddress === 'string' &&
        Array.isArray(event.records)
      )
        update(event);
    });
    const refresh = () =>
      native
        .getSnapshot()
        .then(update)
        .catch(() => {});
    refresh();
    const timer = setInterval(refresh, 1500);
    return () => {
      alive = false;
      clearInterval(timer);
      subscription.remove();
      native.stopTest().catch(() => {});
    };
  }, [native]);
  const active = snapshot.records.some(item => item.active);
  const action = async (stop: boolean) => {
    if (!native) return;
    setBusy(true);
    setError('');
    try {
      setSnapshot(await (stop ? native.stopTest() : native.startTest()));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };
  const addresses = [
    ...new Set([...bands, ...snapshot.records.map(item => item.address)]),
  ];
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView
        style={[styles.fill, { backgroundColor: colors.background }]}
      >
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.row}>
            <Text style={[styles.heading, { color: colors.text }]}>
              Wear detection test
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={styles.button}
            >
              <Text style={{ color: colors.accent }}>Close</Text>
            </Pressable>
          </View>
          <Text style={[styles.copy, { color: colors.muted }]}>
            Test one band at a time. Connect it on the Band page, start here,
            then wear it, take it off, and put it back on. Keep this screen open
            for up to three minutes. Close the test before switching bands.
          </Text>
          <Text style={[styles.copy, { color: colors.text }]}>
            Connected: {snapshot.connectedAddress || 'No authenticated band'}
          </Text>
          <Text style={[styles.copy, { color: colors.muted }]}>
            Results are retained for both bands during this app session. Live
            reporting is a model-specific feature. No response means
            unconfirmed.
          </Text>
          {!native && (
            <Text style={{ color: colors.errorText }}>
              Install the updated Android build to run this test.
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            testID="wear-test-start-stop"
            disabled={
              !native || busy || (!active && !snapshot.connectedAddress)
            }
            onPress={() => action(active)}
            style={[
              styles.button,
              { backgroundColor: colors.secondary },
              busy && styles.busy,
            ]}
          >
            <Text style={{ color: colors.accent }}>
              {busy
                ? 'Please wait…'
                : active
                ? 'Stop test'
                : 'Start test on connected band'}
            </Text>
          </Pressable>
          {!!error && <Text style={{ color: colors.errorText }}>{error}</Text>}
          {addresses.map(address => {
            const result = snapshot.records.find(
              item => item.address === address,
            );
            const current =
              result?.active && snapshot.connectedAddress === address;
            const state = current ? result.wearState : 'unknown';
            const verified =
              (result?.onCount ?? 0) > 0 &&
              (result?.offCount ?? 0) > 0 &&
              (result?.transitions ?? 0) >= 2;
            return (
              <View
                key={address}
                style={[
                  styles.card,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text selectable style={[styles.title, { color: colors.text }]}>
                  {address.toUpperCase()}
                </Text>
                <Text
                  style={[
                    styles.state,
                    {
                      color:
                        state === 'off_wrist'
                          ? colors.errorText
                          : colors.accent,
                    },
                  ]}
                >
                  {state === 'on_wrist'
                    ? 'ON WRIST'
                    : state === 'off_wrist'
                    ? 'OFF WRIST'
                    : 'UNKNOWN / NOT MONITORING'}
                </Text>
                <Text style={[styles.copy, { color: colors.text }]}>
                  Standard wear detection: {capabilityLabel(result?.capability)}
                </Text>
                <Text style={[styles.copy, { color: colors.text }]}>
                  Live removal reporting: {liveLabel(result?.liveSupport)}
                </Text>
                <Text style={[styles.copy, { color: colors.muted }]}>
                  {result?.detail ?? 'Connect this band and start its test.'}
                </Text>
                {!!result?.lastReportAt && (
                  <Text style={[styles.copy, { color: colors.muted }]}>
                    Last report:{' '}
                    {new Date(result.lastReportAt).toLocaleTimeString()} · Last
                    known: {result.lastWearState?.replace('_', ' ')}
                  </Text>
                )}
                <Text style={[styles.copy, { color: colors.text }]}>
                  On-wrist observations: {result?.onCount ?? 0} · Off-wrist
                  observations: {result?.offCount ?? 0}
                </Text>
                <Text style={[styles.copy, { color: colors.accent }]}>
                  {verified
                    ? 'Removal and re-wear transitions observed ✓'
                    : 'Removal and re-wear not yet verified'}
                </Text>
              </View>
            );
          })}
          <Text style={[styles.copy, { color: colors.muted }]}>
            Bluetooth disconnection and missing reports are never counted as
            removal. An off-wrist report is a sensor observation, not proof of
            who is wearing the band.
          </Text>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20, gap: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
  },
  heading: { fontSize: 23, fontWeight: '700' },
  title: { fontSize: 16, fontWeight: '700' },
  state: { fontSize: 20, fontWeight: '700' },
  copy: { fontSize: 14, lineHeight: 21 },
  button: { padding: 14, borderRadius: 12 },
  busy: { opacity: 0.5 },
  card: { padding: 16, borderRadius: 16, borderWidth: 1, gap: 10 },
});
