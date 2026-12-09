import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { Palette } from './theme';

export type SaveFeedback = {
  success: boolean;
  title: string;
  message: string;
  details?: Array<{ label: string; value: string }>;
};

export default function ResultModal({
  feedback,
  colors,
  close,
}: {
  feedback?: SaveFeedback;
  colors: Palette;
  close: () => void;
}) {
  if (!feedback) return null;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={close}>
      <View style={s.backdrop}>
        <View
          accessibilityViewIsModal
          style={[
            s.dialog,
            { backgroundColor: colors.background, borderColor: colors.border },
          ]}
        >
          <ScrollView contentContainerStyle={s.content} bounces={false}>
            <View
              style={[
                s.badge,
                {
                  backgroundColor: feedback.success
                    ? colors.action
                    : colors.errorSurface,
                },
              ]}
            >
              <Text
                accessible={false}
                style={[
                  s.symbol,
                  {
                    color: feedback.success
                      ? colors.onAccent
                      : colors.errorText,
                  },
                ]}
              >
                {feedback.success ? '✓' : '!'}
              </Text>
            </View>
            <Text style={[s.eyebrow, { color: colors.caption }]}>
              {feedback.success ? 'SAVED TO YOUR BAND' : 'NEEDS YOUR ATTENTION'}
            </Text>
            <Text
              accessibilityRole="header"
              style={[s.title, { color: colors.text }]}
            >
              {feedback.title}
            </Text>
            <Text
              accessibilityRole="alert"
              style={[s.message, { color: colors.muted }]}
            >
              {feedback.message}
            </Text>
            {!!feedback.details?.length && (
              <View
                style={[
                  s.summary,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                {feedback.details.map(detail => (
                  <View key={detail.label} style={s.row}>
                    <Text style={[s.detailLabel, { color: colors.caption }]}>
                      {detail.label}
                    </Text>
                    <Text style={[s.detailValue, { color: colors.text }]}>
                      {detail.value}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            onPress={close}
            style={({ pressed }) => [
              s.button,
              { backgroundColor: colors.action },
              pressed && s.pressed,
            ]}
          >
            <Text style={[s.buttonText, { color: colors.onAccent }]}>
              {feedback.success ? 'Done' : 'Back to settings'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  dialog: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '85%',
    borderRadius: 28,
    borderWidth: 1,
    padding: 24,
    gap: 22,
  },
  content: { alignItems: 'center', gap: 14 },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  symbol: { fontSize: 30, fontWeight: '700' },
  eyebrow: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.6,
    textAlign: 'center',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  message: { fontSize: 13, lineHeight: 20, textAlign: 'center' },
  summary: {
    alignSelf: 'stretch',
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 14,
    marginTop: 4,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 14,
  },
  detailLabel: { fontSize: 12, flexShrink: 1 },
  detailValue: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'right',
  },
  button: {
    minHeight: 48,
    padding: 15,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.75 },
});
