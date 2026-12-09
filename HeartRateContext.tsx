import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { heartRateCategory, type HeartContext } from './heartRate';
import type { Palette } from './theme';

export default function HeartRateContext({
  bpm,
  age,
  context,
  onChange,
  colors,
  selectable,
}: {
  bpm?: number;
  age?: number;
  context: HeartContext;
  onChange: (value: HeartContext) => void;
  colors: Palette;
  selectable: boolean;
}) {
  const category = heartRateCategory(bpm, context, age);
  return (
    <View style={s.section} testID="heart-rate-context">
      {selectable && (
        <>
          <Text style={[s.caption, { color: colors.caption }]}>
            Measurement context
          </Text>
          <View style={s.choices}>
            {(
              [
                { key: 'unknown', label: 'General' },
                { key: 'resting', label: 'At rest' },
                { key: 'active', label: 'Active' },
              ] as const
            ).map(item => (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityLabel={`Heart rate context: ${item.label}`}
                accessibilityState={{ selected: context === item.key }}
                onPress={() => onChange(item.key)}
                style={[
                  s.choice,
                  {
                    backgroundColor:
                      context === item.key
                        ? colors.heartSurface
                        : colors.surface,
                    borderColor:
                      context === item.key ? colors.heartBorder : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    s.caption,
                    {
                      color:
                        context === item.key ? colors.heart : colors.caption,
                    },
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      {category && (
        <View style={[s.explanation, { backgroundColor: colors.heartSurface }]}>
          <Text
            testID="heart-rate-category"
            style={[s.category, { color: colors.heart }]}
            accessibilityLiveRegion="polite"
          >
            {category.label}
          </Text>
          <Text style={[s.detail, { color: colors.caption }]}>
            {category.detail}
          </Text>
        </View>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  section: { gap: 10 },
  caption: { fontSize: 11 },
  choices: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  choice: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 16,
  },
  explanation: { borderRadius: 18, padding: 14, gap: 6 },
  category: { fontSize: 14, fontWeight: '600' },
  detail: { fontSize: 11, lineHeight: 17 },
});
