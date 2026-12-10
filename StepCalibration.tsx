import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { Palette } from './theme';

export default function StepCalibration({
  scale,
  colors,
  save,
}: {
  scale: number;
  colors: Palette;
  save: (scale: number) => void | Promise<void>;
}) {
  const [reported, setReported] = useState('');
  const [reference, setReference] = useState('');
  const [raw, setRaw] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const computed = (Number(reference) / Number(reported)) * (raw ? 1 : scale);
  const valid =
    /^\d+$/.test(reference) &&
    /^\d+$/.test(reported) &&
    Number(reference) > 0 &&
    Number(reported) > 0 &&
    Number.isFinite(computed) &&
    computed >= 0.2 &&
    computed <= 2;
  const apply = async (value: number) => {
    if (saving) return;
    setSaving(true);
    setMessage('');
    setError(false);
    try {
      await save(value);
      setReported('');
      setReference('');
      setMessage(
        `Calibration saved: ${value.toFixed(
          3,
        )}×. Raw band records are unchanged.`,
      );
    } catch (failure) {
      setError(true);
      setMessage(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSaving(false);
    }
  };
  return (
    <View style={s.content}>
      <Text style={[s.title, { color: colors.text }]}>
        Step calibration · {scale.toFixed(3)}×
      </Text>
      <Text style={[s.detail, { color: colors.caption }]}>
        Compare the same walking interval on both devices. A fixed multiplier
        adjusts the displayed total; it cannot remove individual false steps.
        Use a manually counted walk for a better reference.
      </Text>
      <View style={s.row}>
        {['App count', 'Raw band count'].map((label, index) => (
          <Pressable
            key={label}
            disabled={saving}
            accessibilityRole="button"
            accessibilityState={{ selected: raw === Boolean(index) }}
            onPress={() => {
              setRaw(Boolean(index));
              setMessage('');
            }}
            style={[
              s.choice,
              {
                backgroundColor:
                  raw === Boolean(index) ? colors.secondary : colors.surface,
                borderColor:
                  raw === Boolean(index) ? colors.action : colors.border,
              },
            ]}
          >
            <Text style={{ color: colors.text }}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        accessibilityLabel={
          raw
            ? 'Raw band steps in comparison walk'
            : 'Displayed app steps in comparison walk'
        }
        value={reported}
        editable={!saving}
        onChangeText={value => {
          setReported(value);
          setMessage('');
        }}
        keyboardType="number-pad"
        placeholder={raw ? 'Raw band steps' : 'App steps, e.g. 122'}
        placeholderTextColor={colors.caption}
        style={[
          s.input,
          { color: colors.text, borderColor: colors.inputBorder },
        ]}
      />
      <TextInput
        accessibilityLabel="Reference steps in comparison walk"
        value={reference}
        editable={!saving}
        onChangeText={value => {
          setReference(value);
          setMessage('');
        }}
        keyboardType="number-pad"
        placeholder="Reference steps, e.g. 90"
        placeholderTextColor={colors.caption}
        style={[
          s.input,
          { color: colors.text, borderColor: colors.inputBorder },
        ]}
      />
      <Text style={[s.detail, { color: colors.caption }]}>
        {valid
          ? `Suggested factor: ${computed.toFixed(3)}×${
              raw ? '' : ' · accounts for your existing adjustment'
            }`
          : 'Enter both counts to calculate a precise factor.'}
      </Text>
      <Pressable
        accessibilityRole="button"
        disabled={!valid || saving}
        onPress={() => apply(computed)}
        style={[
          s.button,
          {
            backgroundColor:
              valid && !saving ? colors.action : colors.secondary,
          },
        ]}
      >
        <Text
          style={{ color: valid && !saving ? colors.onAccent : colors.caption }}
        >
          {saving ? 'Saving…' : 'Apply comparison'}
        </Text>
      </Pressable>
      <View style={s.row}>
        {[(0.85 * 90) / 122, 0.75, 0.85, 1].map(value => (
          <Pressable
            key={value}
            accessibilityRole="button"
            disabled={saving}
            onPress={() => apply(value)}
            style={[s.choice, { borderColor: colors.border }]}
          >
            <Text style={{ color: colors.text }}>{value.toFixed(3)}×</Text>
          </Pressable>
        ))}
      </View>
      {!!message && (
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole={error ? 'alert' : undefined}
          style={[
            s.detail,
            { color: error ? colors.errorText : colors.caption },
          ]}
        >
          {message}
        </Text>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  content: { gap: 12 },
  title: { fontSize: 18, fontWeight: '600' },
  detail: { fontSize: 12, lineHeight: 19 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  input: { borderWidth: 1, borderRadius: 14, padding: 14, fontSize: 15 },
  button: { borderRadius: 16, padding: 15, alignItems: 'center' },
});
