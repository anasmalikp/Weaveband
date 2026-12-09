import React, { useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { Palette } from './theme';

const ROW = 48;
type Column = {
  label: string;
  min: number;
  max: number;
  value: number;
  pad?: boolean;
};

function Wheel({
  column,
  colors,
  change,
}: {
  column: Column;
  colors: Palette;
  change: (value: number) => void;
}) {
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const initialOffset = useRef({
    x: 0,
    y: (column.value - column.min) * ROW,
  }).current;
  const choose = (value: number) => {
    const next = Math.max(column.min, Math.min(column.max, value));
    change(next);
    scroll.current?.scrollTo({ y: (next - column.min) * ROW, animated: false });
  };
  return (
    <View style={s.column}>
      <Text style={[s.unit, { color: colors.caption }]}>{column.label}</Text>
      <View
        accessibilityRole="adjustable"
        accessibilityLabel={column.label}
        accessibilityValue={{
          min: column.min,
          max: column.max,
          now: column.value,
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={event =>
          choose(
            column.value +
              (event.nativeEvent.actionName === 'increment' ? 1 : -1),
          )
        }
        style={s.wheel}
      >
        <View
          pointerEvents="none"
          style={[
            s.selection,
            { backgroundColor: colors.secondary, borderColor: colors.border },
          ]}
        />
        <ScrollView
          ref={scroll}
          testID={`wheel-${column.label}`}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          snapToInterval={ROW}
          decelerationRate="fast"
          contentContainerStyle={s.wheelContent}
          contentOffset={initialOffset}
          onLayout={() =>
            scroll.current?.scrollTo({
              y: initialOffset.y,
              animated: false,
            })
          }
          onScroll={event =>
            change(
              Math.max(
                column.min,
                Math.min(
                  column.max,
                  column.min +
                    Math.round(event.nativeEvent.contentOffset.y / ROW),
                ),
              ),
            )
          }
          scrollEventThrottle={16}
        >
          {Array.from(
            { length: column.max - column.min + 1 },
            (_, i) => column.min + i,
          ).map(value => (
            <Pressable
              key={value}
              accessible={false}
              onPress={() => choose(value)}
              style={s.option}
            >
              <Text
                accessible={false}
                style={[
                  s.number,
                  value === column.value ? s.selectedNumber : s.otherNumber,
                  {
                    color:
                      value === column.value ? colors.text : colors.caption,
                  },
                ]}
              >
                {column.pad ? String(value).padStart(2, '0') : value}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

export default function WheelPicker({
  title,
  columns,
  colors,
  confirm,
  close,
  duration = false,
}: {
  title: string;
  columns: Column[];
  colors: Palette;
  confirm: (values: number[]) => void;
  close: () => void;
  duration?: boolean;
}) {
  const [values, setValues] = useState(columns.map(column => column.value));
  return (
    <Modal transparent animationType="fade" visible onRequestClose={close}>
      <View style={s.backdrop}>
        <View
          accessibilityViewIsModal
          style={[
            s.dialog,
            { backgroundColor: colors.background, borderColor: colors.border },
          ]}
        >
          <Text
            accessibilityRole="header"
            style={[s.title, { color: colors.text }]}
          >
            {title}
          </Text>
          <Text style={[s.hint, { color: colors.caption }]}>
            Swipe the wheels to select
          </Text>
          <View style={s.columns}>
            {columns.map((column, index) => (
              <React.Fragment key={column.label}>
                {index > 0 && (
                  <Text style={[s.colon, { color: colors.text }]}>:</Text>
                )}
                <Wheel
                  key={
                    duration && index === 1 && values[0] === 24
                      ? 'full-day'
                      : column.label
                  }
                  column={{
                    ...column,
                    max:
                      duration && index === 1 && values[0] === 24
                        ? 0
                        : column.max,
                    value: values[index],
                  }}
                  colors={colors}
                  change={value =>
                    setValues(previous => {
                      const next = previous.map((v, i) =>
                        i === index ? value : v,
                      );
                      if (duration && next[0] === 24) next[1] = 0;
                      return next.every((v, i) => v === previous[i])
                        ? previous
                        : next;
                    })
                  }
                />
              </React.Fragment>
            ))}
          </View>
          <View style={s.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={close}
              style={s.action}
            >
              <Text style={[s.actionText, { color: colors.text }]}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => confirm(values)}
              style={[s.action, { backgroundColor: colors.action }]}
            >
              <Text style={[s.actionText, { color: colors.onAccent }]}>
                Done
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    borderRadius: 28,
    padding: 24,
  },
  title: { fontSize: 24, fontWeight: '700' },
  hint: { marginTop: 8, fontSize: 14 },
  columns: { flexDirection: 'row', alignItems: 'center', marginVertical: 20 },
  column: { flex: 1 },
  unit: { textAlign: 'center', fontSize: 14, marginBottom: 8 },
  wheel: { height: ROW * 5, overflow: 'hidden' },
  wheelContent: { paddingVertical: ROW * 2 },
  selection: {
    position: 'absolute',
    top: ROW * 2,
    height: ROW,
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderRadius: 8,
  },
  option: { height: ROW, alignItems: 'center', justifyContent: 'center' },
  number: { fontSize: 28, fontVariant: ['tabular-nums'] },
  selectedNumber: { opacity: 1, fontWeight: '700' },
  otherNumber: { opacity: 0.5, fontWeight: '400' },
  colon: { fontSize: 28, marginTop: 26, marginHorizontal: 8 },
  actions: { flexDirection: 'row', gap: 12 },
  action: {
    flex: 1,
    paddingVertical: 16,
    alignItems: 'center',
    borderRadius: 16,
  },
  actionText: { fontSize: 16, fontWeight: '600' },
});
