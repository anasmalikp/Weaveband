import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Palette } from './theme';

export default function ActivityDetails({
  activity,
  stepGoal,
  colors,
  editGoal,
  workouts,
}: {
  activity?: { steps: number; distance: number; calories: number };
  stepGoal?: number;
  colors: Palette;
  editGoal: () => void;
  workouts: () => void;
}) {
  const percent =
    activity && stepGoal && stepGoal > 0
      ? Math.round((activity.steps / stepGoal) * 100)
      : undefined;
  return (
    <View style={s.page} testID="activity-details">
      <Text style={[s.caption, { color: colors.caption }]}>
        TODAY · LATEST BAND READING
      </Text>
      <View
        style={[
          s.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <View style={s.row}>
          <Text style={[s.heading, { color: colors.text }]}>Steps</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit step goal"
            onPress={editGoal}
            style={s.linkButton}
          >
            <Text style={[s.link, { color: colors.accent }]}>Edit goal ›</Text>
          </Pressable>
        </View>
        <Text style={[s.steps, { color: colors.text }]}>
          {activity?.steps.toLocaleString() ?? '—'}
        </Text>
        <Text style={[s.body, { color: colors.caption }]}>
          {stepGoal
            ? `of ${stepGoal.toLocaleString()} steps`
            : 'Set a daily step goal to track your progress.'}
        </Text>
        <View
          accessibilityRole="progressbar"
          accessibilityLabel="Daily step goal progress"
          accessibilityValue={
            percent === undefined
              ? { text: 'Awaiting a reading or goal' }
              : {
                  min: 0,
                  max: 100,
                  now: Math.min(100, percent),
                  text: `${percent}% of goal`,
                }
          }
          style={[s.track, { backgroundColor: colors.secondary }]}
        >
          <View
            style={[
              s.fill,
              {
                width: `${Math.max(0, Math.min(100, percent ?? 0))}%`,
                backgroundColor: colors.accent,
              },
            ]}
          />
        </View>
        <Text style={[s.body, { color: colors.text }]}>
          {percent === undefined
            ? 'Pull down to refresh your readings.'
            : `${percent}% complete · ${Math.max(
                0,
                stepGoal! - activity!.steps,
              ).toLocaleString()} steps remaining`}
        </Text>
      </View>
      <View
        style={[
          s.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[s.heading, { color: colors.text }]}>Movement</Text>
        {[
          ['Distance', activity ? activity.distance.toFixed(2) : '—', 'km'],
          ['Energy', activity ? activity.calories.toFixed(0) : '—', 'kcal'],
        ].map(([label, value, unit]) => (
          <View key={label} style={[s.metric, { borderColor: colors.divider }]}>
            <Text style={[s.body, { color: colors.caption }]}>{label}</Text>
            <Text style={[s.value, { color: colors.text }]}>
              {value}{' '}
              <Text style={[s.body, { color: colors.caption }]}>{unit}</Text>
            </Text>
          </View>
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open workout details"
        onPress={workouts}
        style={({ pressed }) => [
          s.card,
          s.row,
          {
            backgroundColor: colors.secondary,
            borderColor: colors.secondaryBorder,
            opacity: pressed ? 0.75 : 1,
          },
        ]}
      >
        <Text style={[s.heading, { color: colors.secondaryText }]}>
          Workouts
        </Text>
        <Text style={[s.link, { color: colors.secondaryText }]}>
          View sessions ›
        </Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  page: { gap: 18 },
  card: { padding: 22, gap: 16, borderRadius: 28, borderWidth: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  caption: { fontSize: 10, letterSpacing: 1 },
  heading: { fontSize: 19, fontWeight: '600' },
  body: { fontSize: 13, lineHeight: 20 },
  steps: { fontSize: 58, fontWeight: '500', letterSpacing: -2 },
  value: { fontSize: 29, fontWeight: '500' },
  link: { fontSize: 13, fontWeight: '600' },
  linkButton: { minHeight: 44, justifyContent: 'center', paddingLeft: 10 },
  track: { height: 12, borderRadius: 6, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 6 },
  metric: { gap: 7, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth },
});
