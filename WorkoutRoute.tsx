import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  requireNativeComponent,
  StyleSheet,
  Text,
  View,
  type ViewProps,
} from 'react-native';
import type { DeviceRecord } from './health';
import type { Palette } from './theme';
import { workoutRoute, type RoutePoint } from './workouts';

const RoutePreview = requireNativeComponent<
  ViewProps & { points: RoutePoint[]; lineColor: string; gridColor: string }
>('BandWorkoutRoute');
export default function WorkoutRoute({
  record,
  supported,
  colors,
}: {
  record: DeviceRecord;
  supported: boolean | undefined;
  colors: Palette;
}) {
  const [open, setOpen] = useState(false);
  const points = workoutRoute(record);
  const available = points.length >= 2;
  const first = points[0],
    last = points.at(-1);
  return (
    <View
      style={[
        s.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Text style={[s.title, { color: colors.text }]}>GPS route</Text>
      <Text style={[s.copy, { color: colors.muted }]}>
        {available
          ? `${points.length.toLocaleString()} recorded coordinates`
          : record.gpsFormat === true || supported === true
          ? 'GPS supported · No route coordinates were recorded for this workout.'
          : supported === false
          ? 'GPS is not supported by this band.'
          : 'GPS support has not been confirmed by this band.'}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="View GPS route"
        accessibilityState={{ disabled: !available }}
        disabled={!available}
        onPress={() => setOpen(true)}
        style={[
          s.button,
          { backgroundColor: colors.secondary },
          !available && s.dim,
        ]}
      >
        <Text style={[s.buttonText, { color: colors.secondaryText }]}>
          View GPS route
        </Text>
      </Pressable>
      <Modal
        visible={open && available}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={s.backdrop}>
          <View style={[s.sheet, { backgroundColor: colors.surface }]}>
            <Text style={[s.title, { color: colors.text }]}>
              Recorded route
            </Text>
            <RoutePreview
              points={points}
              lineColor={colors.accent}
              gridColor={colors.border}
              style={s.preview}
              accessibilityLabel={`Route preview with ${points.length} recorded GPS points`}
            />
            <Text style={[s.copy, { color: colors.muted }]}>
              Route shape from your band’s coordinates. Gaps are kept separate.
            </Text>
            {first && last && (
              <Text
                style={[s.copy, { color: colors.text }]}
              >{`Start: ${first.latitude.toFixed(6)}, ${first.longitude.toFixed(
                6,
              )}\nEnd: ${last.latitude.toFixed(6)}, ${last.longitude.toFixed(
                6,
              )}`}</Text>
            )}
            {record.routeTruncated === true && (
              <Text style={[s.copy, { color: colors.muted }]}>
                This preview contains a partial route because the import limit
                was reached.
              </Text>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close GPS route"
              onPress={() => setOpen(false)}
              style={[s.button, { backgroundColor: colors.secondary }]}
            >
              <Text style={[s.buttonText, { color: colors.secondaryText }]}>
                Close route
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}
const s = StyleSheet.create({
  card: { padding: 18, borderRadius: 22, borderWidth: 1, gap: 12 },
  title: { fontSize: 19, fontWeight: '600' },
  copy: { fontSize: 14, lineHeight: 21 },
  button: {
    minHeight: 48,
    padding: 14,
    borderRadius: 16,
    justifyContent: 'center',
  },
  buttonText: { fontSize: 14, fontWeight: '600' },
  dim: { opacity: 0.45 },
  backdrop: {
    flex: 1,
    backgroundColor: '#00000099',
    padding: 20,
    justifyContent: 'center',
  },
  sheet: {
    padding: 20,
    borderRadius: 24,
    gap: 16,
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
  },
  preview: { width: '100%', height: 240 },
});
