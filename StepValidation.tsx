import React, { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Palette } from './theme';
import {
  stepSnapshot,
  stepTestReport,
  stepTestResult,
  validationModes,
  type StepReading,
  type StepSnapshot,
  type StepTest,
  type ValidationMode,
} from './stepValidationData';

type Props = {
  address?: string;
  connected: boolean;
  connectionId: number;
  disabled: boolean;
  scale: number;
  colors: Palette;
  read: () => Promise<StepReading>;
  load: (address: string) => Promise<StepTest[]>;
  save: (address: string, tests: StepTest[]) => Promise<void>;
};
export default function StepValidation({
  address,
  connected,
  connectionId,
  disabled,
  scale,
  colors,
  read,
  load,
  save,
}: Props) {
  const [mode, setMode] = useState<ValidationMode>('walk');
  const [start, setStart] = useState<StepSnapshot>();
  const [factor, setFactor] = useState(scale);
  const [actual, setActual] = useState('200');
  const [bandDelta, setBandDelta] = useState('');
  const [tests, setTests] = useState<StepTest[]>([]);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<StepSnapshot>();
  const epoch = useRef(0);
  const active = useRef(false);
  const inFlight = useRef(false);
  useEffect(() => {
    const token = ++epoch.current;
    if (active.current)
      setNotice(
        'The connection changed. The unfinished test was cancelled; start again.',
      );
    active.current = false;
    setStart(undefined);
    setPreview(undefined);
    setBusy(false);
    inFlight.current = false;
    setLoaded(false);
    setTests([]);
    setError('');
    if (address) {
      load(address)
        .then(rows => {
          if (epoch.current !== token) return;
          if (!Array.isArray(rows))
            throw new Error('Saved tests could not be opened.');
          rows.forEach(row => stepTestResult(row));
          setTests(
            rows.filter(row => row.start.address === address).slice(0, 20),
          );
          setLoaded(true);
        })
        .catch(failure => {
          if (epoch.current === token)
            setError(
              String(failure instanceof Error ? failure.message : failure),
            );
        });
    }
    return () => {
      epoch.current = token + 1;
    };
  }, [address, connected, connectionId, load]);
  const perform = async (action: 'start' | 'preview' | 'finish') => {
    if (!address || !connected || disabled || inFlight.current || !loaded)
      return;
    if (
      action === 'finish' &&
      (!/^\d+$/.test(actual) || (bandDelta !== '' && !/^\d+$/.test(bandDelta)))
    ) {
      setError(
        'Enter whole step counts, or leave the optional band display increase blank.',
      );
      return;
    }
    const token = epoch.current;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const sample = stepSnapshot(await read(), address);
      if (epoch.current !== token) return;
      if (action === 'start') {
        setStart(sample);
        setPreview(sample);
        setFactor(scale);
        active.current = true;
      } else if (start) {
        const test: StepTest = {
          id: address + ':' + start.recordedAt,
          mode,
          start,
          end: sample,
          scale: factor,
          actual: Number(actual),
          ...(bandDelta === '' ? {} : { bandDelta: Number(bandDelta) }),
        };
        // Preview validates counter/session continuity without requiring the final manual count.
        stepTestResult(
          action === 'preview'
            ? { ...test, actual: mode === 'walk' ? 1 : 0 }
            : test,
        );
        setPreview(sample);
        if (action === 'finish') {
          const next = [test, ...tests.filter(row => row.id !== test.id)].slice(
            0,
            20,
          );
          await save(address, next);
          if (epoch.current !== token) return;
          setTests(next);
          setStart(undefined);
          active.current = false;
          setNotice('Test saved on this phone. Your calibration is unchanged.');
        }
      }
    } catch (failure) {
      if (epoch.current === token)
        setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (epoch.current === token) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  };
  const locked = busy || disabled || !connected || !address || !loaded;
  const button = (label: string, action: () => void, blocked = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={blocked}
      onPress={action}
      style={[
        s.button,
        { backgroundColor: blocked ? colors.secondary : colors.action },
      ]}
    >
      <Text style={{ color: blocked ? colors.caption : colors.onAccent }}>
        {label}
      </Text>
    </Pressable>
  );
  const latest = tests[0];
  const result = latest ? stepTestResult(latest) : undefined;
  return (
    <View
      testID="step-validation"
      style={[
        s.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Text style={[s.title, { color: colors.text }]}>Step validation</Text>
      <Text style={[s.body, { color: colors.caption }]}>
        Find where extra steps appear. Tests read fresh totals from the
        connected band and never change calibration.
      </Text>
      {!connected && (
        <Text style={{ color: colors.caption }}>
          Connect your band to start a test. Saved results remain available.
        </Text>
      )}
      {!start ? (
        <>
          <View style={s.row}>
            {(Object.keys(validationModes) as ValidationMode[]).map(value => (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected: value === mode }}
                disabled={busy}
                onPress={() => {
                  setMode(value);
                  setActual(value === 'walk' ? '200' : '0');
                  setBandDelta('');
                }}
                style={[
                  s.choice,
                  {
                    borderColor: value === mode ? colors.accent : colors.border,
                  },
                ]}
              >
                <Text style={{ color: colors.text }}>
                  {validationModes[value]}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={[s.body, { color: colors.caption }]}>
            First stand still and let earlier steps finish updating. Note the
            band display total, then start. Keep this page open until you save
            or cancel.
          </Text>
          {button(
            busy ? 'Reading band?' : 'Start step test',
            () => {
              perform('start');
            },
            locked,
          )}
        </>
      ) : (
        <>
          <Text style={[s.body, { color: colors.text }]}>
            {validationModes[mode]} ? factor at start {factor.toFixed(3)}?
          </Text>
          <Text style={[s.body, { color: colors.text }]}>
            Starting raw total: {start.steps.toLocaleString()} ?{' '}
            {new Date(start.recordedAt).toLocaleTimeString()}
          </Text>
          <Text style={[s.body, { color: colors.caption }]}>
            {mode === 'walk'
              ? 'Walk and count each footfall, including both feet. Stop, wait about 10 seconds for updates, then read again or finish.'
              : mode === 'seated'
              ? 'Remain seated and move your arms normally without taking steps. Then stop moving and wait for updates.'
              : 'Remain still without walking. Read again and finish to check whether totals change on repeated reads.'}
          </Text>
          {preview && (
            <Text
              accessibilityLiveRegion="polite"
              style={[s.value, { color: colors.text }]}
            >
              Raw increase: {preview.steps - start.steps}
            </Text>
          )}
          <Text style={{ color: colors.text }}>
            Actual manually counted steps
          </Text>
          <TextInput
            accessibilityLabel="Actual steps in validation test"
            keyboardType="number-pad"
            value={actual}
            editable={!busy}
            onChangeText={setActual}
            style={[
              s.input,
              { color: colors.text, borderColor: colors.inputBorder },
            ]}
          />
          <Text style={{ color: colors.text }}>
            Increase shown on band (optional)
          </Text>
          <TextInput
            accessibilityLabel="Band display increase in validation test"
            keyboardType="number-pad"
            value={bandDelta}
            editable={!busy}
            onChangeText={setBandDelta}
            placeholder="Ending band display minus starting display"
            placeholderTextColor={colors.caption}
            style={[
              s.input,
              { color: colors.text, borderColor: colors.inputBorder },
            ]}
          />
          <View style={s.row}>
            {button(
              'Read again',
              () => {
                perform('preview');
              },
              locked,
            )}
            {button(
              'Finish and save test',
              () => {
                perform('finish');
              },
              locked,
            )}
            {button(
              'Cancel step test',
              () => {
                setStart(undefined);
                setPreview(undefined);
                active.current = false;
                setError('');
              },
              busy,
            )}
          </View>
        </>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={{ color: colors.errorText }}>
          {error}
        </Text>
      )}
      {!!notice && (
        <Text
          accessibilityLiveRegion="polite"
          style={[s.body, { color: colors.caption }]}
        >
          {notice}
        </Text>
      )}
      {latest && result && (
        <>
          <Text style={[s.title, { color: colors.text }]}>
            Latest result ? {validationModes[latest.mode]}
          </Text>
          <Text style={[s.body, { color: colors.caption }]}>
            {new Date(latest.end.recordedAt).toLocaleString()} ?{' '}
            {latest.start.address}
          </Text>
          {[
            ['Actual steps', latest.actual],
            ['Raw band increase', result.rawDelta],
            ['Displayed increase', result.displayedDelta],
            ['Factor at start', latest.scale.toFixed(3) + '?'],
            ['Band display increase', latest.bandDelta ?? 'Not entered'],
            [
              latest.actual === 0 ? 'Extra raw steps' : 'Raw error',
              latest.actual === 0
                ? result.rawDelta
                : result.error +
                  ' steps (' +
                  result.percentError?.toFixed(1) +
                  '%)',
            ],
            [
              'Firmware / device',
              (latest.end.firmware ?? 'Unknown') +
                ' / ' +
                (latest.end.deviceNumber ?? 'Unknown'),
            ],
            ['SDK calculation mode', latest.end.calcType ?? 'Not reported'],
            [
              'Raw totals (start ? end)',
              latest.start.steps + ' ? ' + latest.end.steps,
            ],
          ].map(([label, value]) => (
            <View key={label} style={s.metric}>
              <Text style={{ color: colors.caption }}>{label}</Text>
              <Text style={{ color: colors.text }}>{value}</Text>
            </View>
          ))}
          <Text style={[s.body, { color: colors.text }]}>{result.finding}</Text>
          <Text style={[s.body, { color: colors.caption }]}>
            One interval cannot prove the cause. Repeat at slow, normal and
            brisk speeds, and compare nonwalking activity. Diagnostic readings
            are separate from the dashboard cache.
          </Text>
          {button('Share latest step test', () => {
            Share.share({ message: stepTestReport(latest) }).catch(failure =>
              setError(String(failure)),
            );
          })}
          <Text style={[s.body, { color: colors.caption }]}>
            {tests.length} saved tests ? latest 20 retained on this phone
          </Text>
          {tests.slice(1).map(test => (
            <Pressable
              key={test.id}
              accessibilityRole="button"
              accessibilityLabel={'View step test ' + test.id}
              onPress={() =>
                setTests([test, ...tests.filter(row => row.id !== test.id)])
              }
              style={[s.choice, { borderColor: colors.border }]}
            >
              <Text style={{ color: colors.text }}>
                {validationModes[test.mode]} ?{' '}
                {new Date(test.end.recordedAt).toLocaleString()} ? raw +
                {test.end.steps - test.start.steps} / actual {test.actual}
              </Text>
            </Pressable>
          ))}
        </>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  card: { padding: 22, gap: 14, borderRadius: 28, borderWidth: 1 },
  title: { fontSize: 19, fontWeight: '600' },
  body: { fontSize: 13, lineHeight: 20 },
  value: { fontSize: 23, fontWeight: '500' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  choice: { padding: 12, borderRadius: 14, borderWidth: 1 },
  button: {
    padding: 14,
    borderRadius: 14,
    minHeight: 44,
    justifyContent: 'center',
  },
  input: { padding: 14, borderRadius: 14, borderWidth: 1 },
  metric: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
});
