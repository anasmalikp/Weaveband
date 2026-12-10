import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { validateBandName } from './bandName';
import type { Palette } from './theme';

export default function RenameBand({
  name,
  maximumBytes,
  disabled,
  colors,
  save,
  status,
}: {
  name?: string;
  maximumBytes: number;
  disabled: boolean;
  colors: Palette;
  save: (name: string) => Promise<void>;
  status?: { message: string; error?: boolean };
}) {
  const [draft, setDraft] = useState(name ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    setDraft(name ?? '');
    setError('');
  }, [name]);
  const submit = async () => {
    if (disabled || pending.current) return;
    setError('');
    try {
      const valid = validateBandName(draft, maximumBytes);
      Keyboard.dismiss();
      pending.current = true;
      setSaving(true);
      await save(valid);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };
  return (
    <View testID="rename-band-card" style={s.content}>
      <Text style={[s.title, { color: colors.text }]}>Band name</Text>
      <Text style={[s.caption, { color: colors.caption }]}>
        Change the band’s Bluetooth name. Bluetooth lists may update after
        reconnecting or scanning again.
      </Text>
      <TextInput
        accessibilityLabel="New band name"
        value={draft}
        onChangeText={value => {
          setDraft(value);
          setError('');
        }}
        editable={!disabled && !saving}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="done"
        onSubmitEditing={submit}
        style={[
          s.input,
          {
            color: colors.text,
            backgroundColor: colors.surface,
            borderColor: colors.inputBorder,
          },
        ]}
      />
      <Text style={[s.caption, { color: colors.caption }]}>
        Up to {maximumBytes} basic letters. Accented characters and emoji use
        more space.
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Rename band"
        disabled={disabled || saving || draft.trim() === name}
        onPress={submit}
        style={[
          s.button,
          { backgroundColor: colors.action },
          (disabled || saving) && s.dim,
        ]}
      >
        {saving && <ActivityIndicator size="small" color={colors.onAccent} />}
        <Text style={[s.buttonText, { color: colors.onAccent }]}>
          {saving ? 'Waiting for your band…' : 'Rename band'}
        </Text>
      </Pressable>
      {(error || status?.message) && (
        <Text
          accessibilityRole={error || status?.error ? 'alert' : undefined}
          accessibilityLiveRegion="polite"
          style={[
            s.caption,
            {
              color: error || status?.error ? colors.errorText : colors.caption,
            },
          ]}
        >
          {error || status?.message}
        </Text>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  dim: { opacity: 0.45 },
  content: { gap: 12 },
  title: { fontSize: 18, fontWeight: '600' },
  caption: { fontSize: 11, lineHeight: 18 },
  input: { borderWidth: 1, borderRadius: 16, padding: 14, fontSize: 14 },
  button: {
    borderRadius: 18,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  buttonText: { fontSize: 14, fontWeight: '600' },
});
