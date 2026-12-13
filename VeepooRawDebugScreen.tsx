import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DeviceEventEmitter,
  NativeEventEmitter,
  NativeModules,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { Palette } from './theme';
import type { ValdusDeviceModel } from './valdusSync';

export type DiagnosticMode =
  | 'live_heart'
  | 'ppg_realtime'
  | 'spo2_ppg'
  | 'live_ecg_ppg'
  | 'gatt_sniffer';

export type RawTestEvent = {
  event: 'packet' | 'status' | 'error';
  mode: DiagnosticMode;
  source: string;
  elapsedNanos: number;
  timestampMs: number;
  bpm?: number;
  hr?: number;
  hrv?: number;
  spo2?: number;
  frequency?: number;
  samples?: number[];
  acc?: Array<{ x: number; y: number; z: number }>;
  serviceUuid?: string;
  characteristicUuid?: string;
  byteLength?: number;
  hex?: string;
  bytes?: number[];
  message?: string;
  accepted?: boolean;
  code?: number;
};

export type DiagnosticDeviceInfo = {
  connected: boolean;
  address: string;
  originProtocolVersion: number;
  ecgSupported: boolean;
  fiveMinHeartSupported: boolean;
  spo2Supported: boolean;
  tempSupported: boolean;
  sportModelSupported: boolean;
  mtu: number;
  gattServices: Array<{
    uuid: string;
    characteristics: Array<{
      uuid: string;
      properties: number;
      flags: string;
    }>;
  }>;
};

export type TimedSample = { tMs: number; v: number };

/** Detect systolic/R peaks with adaptive threshold + 300ms refractory guard and compute PPI + RMSSD (ms). */
export function computePpiAndRmssd(samples: TimedSample[]): {
  ppiMs: number[];
  rmssdMs: number | null;
} {
  if (samples.length < 5) return { ppiMs: [], rmssdMs: null };
  const vals = samples.map(s => s.v);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const variance =
    vals.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / vals.length;
  const std = Math.sqrt(variance);
  if (std <= 1e-6) return { ppiMs: [], rmssdMs: null };

  const threshold = mean + 0.5 * std;
  const peaksMs: number[] = [];
  for (let i = 1; i < samples.length - 1; i++) {
    const prev = samples[i - 1].v;
    const curr = samples[i].v;
    const next = samples[i + 1].v;
    if (curr > threshold && curr > prev && curr >= next) {
      const t = samples[i].tMs;
      if (!peaksMs.length || t - peaksMs[peaksMs.length - 1] >= 300) {
        peaksMs.push(t);
      }
    }
  }

  const ppiMs: number[] = [];
  for (let i = 1; i < peaksMs.length; i++) {
    const dt = peaksMs[i] - peaksMs[i - 1];
    if (dt >= 300 && dt <= 2000) ppiMs.push(Math.round(dt));
  }
  if (ppiMs.length < 2) return { ppiMs, rmssdMs: null };

  let sqDiffSum = 0;
  for (let i = 1; i < ppiMs.length; i++) {
    const diff = ppiMs[i] - ppiMs[i - 1];
    sqDiffSum += diff * diff;
  }
  const rmssdMs = Math.round(Math.sqrt(sqDiffSum / (ppiMs.length - 1)) * 10) / 10;
  return { ppiMs, rmssdMs };
}

type RawTestModule = {
  getDiagnosticInfo?: () => Promise<DiagnosticDeviceInfo>;
  startRawDiagnosticStream?: (mode: DiagnosticMode) => Promise<unknown>;
  stopRawDiagnosticStream?: () => Promise<void>;
};

const MODELS: Array<{ id: ValdusDeviceModel; label: string }> = [
  { id: 'vitro', label: 'Vitro' },
  { id: 'vigor', label: 'Vigor' },
  { id: 'vanta', label: 'Vanta' },
];

export default function VeepooRawDebugScreen({
  colors,
  connected,
}: {
  colors: Palette;
  connected: boolean;
}) {
  const native = NativeModules.VeepooRawTest as RawTestModule | undefined;
  const [selectedModel, setSelectedModel] = useState<ValdusDeviceModel>('vigor');
  const [info, setInfo] = useState<DiagnosticDeviceInfo | null>(null);
  const [activeMode, setActiveMode] = useState<DiagnosticMode | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState('');
  const [events, setEvents] = useState<RawTestEvent[]>([]);
  const [packetRateHz, setPacketRateHz] = useState(0);
  const [sampleRateHz, setSampleRateHz] = useState(0);
  const [timedSamples, setTimedSamples] = useState<TimedSample[]>([]);

  const lastModeRef = useRef<DiagnosticMode | null>(null);
  const eventsRef = useRef<RawTestEvent[]>([]);
  const packetTimesRef = useRef<number[]>([]);
  const sampleTimesRef = useRef<number[]>([]);

  const refreshInfo = useCallback(async () => {
    setError('');
    try {
      const next = await native?.getDiagnosticInfo?.();
      if (next) setInfo(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [native]);

  useEffect(() => {
    refreshInfo();
  }, [refreshInfo, connected]);

  const stopStream = useCallback(async () => {
    try {
      await native?.stopRawDiagnosticStream?.();
    } catch {
      // ignore stop errors on teardown
    }
    setActiveMode(null);
    setCountdown(0);
  }, [native]);

  useEffect(() => {
    if (!activeMode) return;
    const timer = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) {
          stopStream();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [activeMode, stopStream]);

  useEffect(() => {
    return () => {
      native?.stopRawDiagnosticStream?.().catch(() => {});
    };
  }, [native]);

  useEffect(() => {
    const onEvent = (raw: unknown) => {
      const payload = raw as RawTestEvent;
      if (!payload || typeof payload !== 'object') return;
      const tMs = payload.elapsedNanos
        ? payload.elapsedNanos / 1_000_000
        : Date.now();

      eventsRef.current = [...eventsRef.current.slice(-499), payload];
      setEvents(eventsRef.current);

      if (payload.event === 'packet') {
        const cutoff = tMs - 2000;
        packetTimesRef.current = [
          ...packetTimesRef.current.filter(t => t >= cutoff),
          tMs,
        ];
        setPacketRateHz(
          Math.round((packetTimesRef.current.length / 2) * 10) / 10,
        );

        if (Array.isArray(payload.samples) && payload.samples.length) {
          const batchCount = payload.samples.length;
          const stepMs = Math.max(1, 1000 / Math.max(25, batchCount * 5));
          const baseT = tMs - (batchCount - 1) * stepMs;
          const additions: TimedSample[] = payload.samples
            .filter(v => Number.isFinite(v) && Math.abs(v) < 2147483647)
            .map((v, idx) => ({ tMs: baseT + idx * stepMs, v }));

          sampleTimesRef.current = [
            ...sampleTimesRef.current.filter(t => t >= cutoff),
            ...additions.map(a => a.tMs),
          ];
          setSampleRateHz(
            Math.round((sampleTimesRef.current.length / 2) * 10) / 10,
          );
          setTimedSamples(prev => [...prev.slice(-600), ...additions]);
        }
      }
    };

    const sub =
      Platform.OS === 'ios' && NativeModules.VeepooRawTest
        ? new NativeEventEmitter(NativeModules.VeepooRawTest).addListener(
            'VeepooRawTestEvent',
            onEvent,
          )
        : DeviceEventEmitter.addListener('VeepooRawTestEvent', onEvent);

    return () => sub.remove();
  }, []);

  const startMode = async (mode: DiagnosticMode) => {
    setError('');
    if (!native?.startRawDiagnosticStream) {
      setError('Native VeepooRawTest module is unavailable in this build.');
      return;
    }
    if (activeMode === mode) {
      await stopStream();
      return;
    }
    eventsRef.current = [];
    packetTimesRef.current = [];
    sampleTimesRef.current = [];
    setEvents([]);
    setTimedSamples([]);
    setPacketRateHz(0);
    setSampleRateHz(0);

    try {
      lastModeRef.current = mode;
      await native.startRawDiagnosticStream(mode);
      setActiveMode(mode);
      setCountdown(60);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setActiveMode(null);
      setCountdown(0);
    }
  };

  const { ppiMs, rmssdMs } = useMemo(
    () => computePpiAndRmssd(timedSamples),
    [timedSamples],
  );

  const exportLog = async () => {
    const sourceCounts: Record<string, number> = {};
    for (const ev of eventsRef.current) {
      sourceCounts[ev.source] = (sourceCounts[ev.source] ?? 0) + 1;
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      model: selectedModel,
      lastMode: lastModeRef.current,
      summary: {
        totalEvents: eventsRef.current.length,
        sourceCounts,
        packetRateHz,
        sampleRateHz,
        ppiCount: ppiMs.length,
        ppiMs,
        rmssdMs,
      },
      capturedEvents: eventsRef.current.slice(-30),
      deviceInfo: info
        ? {
            connected: info.connected,
            address: info.address,
            originProtocolVersion: info.originProtocolVersion,
            mtu: info.mtu,
            serviceCount: info.gattServices.length,
          }
        : null,
    };
    try {
      await Share.share({
        title: `Veepoo Raw Diagnostic (${selectedModel})`,
        message: JSON.stringify(payload, null, 2),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const card = [
    s.card,
    { backgroundColor: colors.surface, borderColor: colors.border },
  ];
  const recentPackets = events.slice(-15).reverse();

  return (
    <View style={s.page} testID="veepoo-raw-debug-screen">
      <View style={card}>
        <Text style={[s.heading, { color: colors.text }]}>
          Raw Sensor Diagnostic Harness
        </Text>
        <Text style={[s.caption, { color: colors.caption }]}>
          Isolated BLE test probe · 60s auto-stop · Production sync untouched
        </Text>
        <View style={s.modelRow}>
          {MODELS.map(m => {
            const selected = selectedModel === m.id;
            return (
              <Pressable
                key={m.id}
                testID={`diag-model-${m.id}`}
                accessibilityRole="button"
                onPress={() => setSelectedModel(m.id)}
                style={[
                  s.modelChip,
                  {
                    borderColor: selected ? colors.accent : colors.border,
                    backgroundColor: selected
                      ? colors.accent + '22'
                      : colors.background,
                  },
                ]}
              >
                <Text
                  style={[
                    s.chipText,
                    { color: selected ? colors.accent : colors.text },
                  ]}
                >
                  {m.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={s.row}>
          <Text style={[s.body, { color: colors.caption }]}>
            {info?.connected
              ? `Connected (${info.address}) · Protocol v${info.originProtocolVersion} · MTU ${info.mtu}`
              : 'Band disconnected'}
          </Text>
          <Pressable onPress={refreshInfo}>
            <Text style={[s.link, { color: colors.accent }]}>Refresh</Text>
          </Pressable>
        </View>
        {info && (
          <Text style={[s.caption, { color: colors.caption }]}>
            Flags: ECG={String(info.ecgSupported)} · 5mHR=
            {String(info.fiveMinHeartSupported)} · SpO2=
            {String(info.spo2Supported)} · Temp={String(info.tempSupported)} ·
            Sport={String(info.sportModelSupported)}
          </Text>
        )}
      </View>

      <View style={card}>
        <View style={s.row}>
          <Text style={[s.heading, { color: colors.text }]}>Test Streams</Text>
          {activeMode && (
            <Text style={[s.timerText, { color: colors.accent }]}>
              Auto-stop in {countdown}s
            </Text>
          )}
        </View>
        {(
          [
            ['ppg_realtime', 'Probe Raw PPG + 3-Axis Accel'],
            ['spo2_ppg', 'Probe SpO2 Raw Green Light PPG'],
            ['live_heart', 'Test Live Heart (BPM)'],
            ['live_ecg_ppg', 'Test Live ECG + PPG'],
            ['gatt_sniffer', 'Sniff Raw BLE Hex Packets'],
          ] as const
        ).map(([mode, label]) => {
          const active = activeMode === mode;
          return (
            <Pressable
              key={mode}
              testID={`diag-btn-${mode}`}
              accessibilityRole="button"
              onPress={() => startMode(mode)}
              style={[
                s.actionBtn,
                active ? s.actionBtnActive : null,
                !active
                  ? {
                      borderColor: colors.accent,
                      backgroundColor: colors.accent + '14',
                    }
                  : null,
              ]}
            >
              <Text
                style={[
                  s.actionText,
                  active ? s.actionTextActive : { color: colors.accent },
                ]}
              >
                {active ? `Stop ${label}` : label}
              </Text>
            </Pressable>
          );
        })}
        {!!error && (
          <Text style={[s.body, { color: colors.errorText }]}>{error}</Text>
        )}
      </View>

      <View style={card}>
        <View style={s.row}>
          <Text style={[s.heading, { color: colors.text }]}>Live Metrics</Text>
          <Pressable
            testID="diag-export-json"
            accessibilityRole="button"
            onPress={exportLog}
          >
            <Text style={[s.link, { color: colors.accent }]}>
              Export JSON Log ↗
            </Text>
          </Pressable>
        </View>
        <View style={s.metricsGrid}>
          <Metric
            label="Packet Rate"
            value={`${packetRateHz} Hz`}
            colors={colors}
          />
          <Metric
            label="Sample Rate"
            value={`${sampleRateHz} Hz`}
            colors={colors}
          />
          <Metric
            label="Frames"
            value={`${events.length}`}
            colors={colors}
          />
          <Metric
            label="Live RMSSD"
            value={rmssdMs !== null ? `${rmssdMs} ms` : '—'}
            colors={colors}
          />
        </View>
        <Text style={[s.caption, { color: colors.caption }]}>
          Recent PPI (ms):{' '}
          {ppiMs.length ? ppiMs.slice(-8).join(', ') : 'Awaiting peaks…'}
        </Text>
      </View>

      <View style={card}>
        <Text style={[s.heading, { color: colors.text }]}>
          Raw Sample & Hex Preview
        </Text>
        <ScrollView style={s.logBox} nestedScrollEnabled>
          {recentPackets.length === 0 ? (
            <Text style={[s.caption, { color: colors.caption }]}>
              Start a diagnostic stream to inspect live packets.
            </Text>
          ) : (
            recentPackets.map((item, idx) => (
              <Text
                key={`${item.elapsedNanos}-${idx}`}
                style={[s.mono, { color: colors.text }]}
              >
                [{item.source}]
                {item.bpm !== undefined ? ` bpm=${item.bpm}` : ''}
                {item.hr !== undefined ? ` hr=${item.hr}` : ''}
                {item.samples?.length
                  ? ` samples(${item.samples.length})=[${item.samples
                      .slice(0, 6)
                      .join(',')}]`
                  : ''}
                {item.acc?.length
                  ? ` acc(${item.acc.length})=(${item.acc[0].x},${item.acc[0].y},${item.acc[0].z})`
                  : ''}
                {item.hex
                  ? ` ${item.characteristicUuid?.slice(0, 8) ?? ''}: ${item.hex}`
                  : ''}
                {item.message ? ` ${item.message}` : ''}
              </Text>
            ))
          )}
        </ScrollView>
      </View>

      {!!info?.gattServices?.length && (
        <View style={card}>
          <Text style={[s.heading, { color: colors.text }]}>
            Discovered GATT Services ({info.gattServices.length})
          </Text>
          {info.gattServices.map(svc => (
            <View key={svc.uuid} style={s.svcBlock}>
              <Text style={[s.mono, { color: colors.accent }]}>{svc.uuid}</Text>
              {svc.characteristics.map(ch => (
                <Text key={ch.uuid} style={[s.mono, { color: colors.caption }]}>
                  · {ch.uuid} [{ch.flags || ch.properties}]
                </Text>
              ))}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function Metric({
  label,
  value,
  colors,
}: {
  label: string;
  value: string;
  colors: Palette;
}) {
  return (
    <View style={[s.metricBox, { borderColor: colors.divider }]}>
      <Text style={[s.caption, { color: colors.caption }]}>{label}</Text>
      <Text style={[s.metricVal, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  page: { gap: 14 },
  card: { padding: 18, borderRadius: 22, borderWidth: 1, gap: 12 },
  heading: { fontSize: 16, fontWeight: '600' },
  body: { fontSize: 13, lineHeight: 19, flex: 1 },
  caption: { fontSize: 12, lineHeight: 18 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  link: { fontSize: 13, fontWeight: '600' },
  modelRow: { flexDirection: 'row', gap: 8 },
  modelChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  chipText: { fontSize: 13, fontWeight: '600' },
  timerText: { fontSize: 12, fontWeight: '700' },
  actionBtn: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
  },
  actionBtnActive: {
    borderColor: '#EA3943',
    backgroundColor: '#EA394318',
  },
  actionText: { fontSize: 14, fontWeight: '600' },
  actionTextActive: { color: '#EA3943' },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metricBox: {
    flexBasis: '47%',
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
    gap: 4,
  },
  metricVal: { fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  logBox: { maxHeight: 200 },
  mono: { fontSize: 11, fontFamily: 'monospace', lineHeight: 16 },
  svcBlock: { gap: 4, paddingTop: 4 },
});
