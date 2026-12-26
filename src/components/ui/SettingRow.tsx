import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { css, cubicBezier } from 'react-native-reanimated';

import { color, GUTTER, radius } from '@/theme';

import { Glass } from './Glass';
import { ChevronRight } from './icons';
import { Text } from './Text';

export function SettingGroup({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <View>
      <View style={styles.heading}>
        <Text variant="heading" accessibilityRole="header">
          {title}
        </Text>
        {hint && (
          <Text variant="caption" tone="secondary">
            {hint}
          </Text>
        )}
      </View>
      <View style={styles.card}>
        <Glass radius={radius.card} />
        {children}
      </View>
    </View>
  );
}

function Names({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={styles.names}>
      <Text>{title}</Text>
      {hint && (
        <Text variant="caption" tone="secondary">
          {hint}
        </Text>
      )}
    </View>
  );
}

interface SwitchRowProps {
  title: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}

export function SwitchRow({ title, hint, value, onChange }: SwitchRowProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      android_ripple={{ color: color.pressed }}
      onPress={() => onChange(!value)}
      style={styles.row}
    >
      <Names title={title} hint={hint} />
      <Animated.View style={[toggle.rail, value ? toggle.railOn : toggle.railOff]}>
        <Animated.View style={[toggle.knob, value ? toggle.knobOn : toggle.knobOff]} />
      </Animated.View>
    </Pressable>
  );
}

interface ChoiceRowProps<T extends string | number> {
  title: string;
  hint?: string;
  options: readonly { value: T; title: string }[];
  value: T;
  onChange: (value: T) => void;
}

export function ChoiceRow<T extends string | number>({
  title,
  hint,
  options,
  value,
  onChange,
}: ChoiceRowProps<T>) {
  return (
    <View style={[styles.row, styles.stacked]}>
      <Names title={title} hint={hint} />
      <View style={styles.options} accessibilityRole="radiogroup">
        {options.map((option) => {
          const isSelected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: isSelected }}
              onPress={() => onChange(option.value)}
              style={[styles.option, isSelected && styles.selected]}
            >
              <Text variant="label" numberOfLines={1} style={{ color: isSelected ? color.ink : color.text }}>
                {option.title}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

interface LinkRowProps {
  title: string;
  hint?: string;
  onPress: () => void;
}

export function LinkRow({ title, hint, onPress }: LinkRowProps) {
  return (
    <Pressable
      accessibilityRole="button"
      android_ripple={{ color: color.pressed }}
      onPress={onPress}
      style={styles.row}
    >
      <Names title={title} hint={hint} />
      <ChevronRight size={20} color={color.tertiary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { paddingHorizontal: GUTTER, paddingBottom: 12, gap: 2 },
  // The ripple of a row must not run out of the round corners.
  card: { marginHorizontal: GUTTER - 6, paddingVertical: 6, borderRadius: radius.card, overflow: 'hidden' },
  row: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  stacked: { flexDirection: 'column', alignItems: 'stretch', gap: 10 },
  names: { flex: 1, gap: 2 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: {
    minHeight: 40,
    minWidth: 64,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: color.control,
  },
  selected: { backgroundColor: color.text },
});

const toggle = css.create({
  rail: {
    width: 50,
    height: 30,
    padding: 3,
    borderRadius: 15,
    transitionProperty: 'backgroundColor',
    transitionDuration: 200,
  },
  railOn: { backgroundColor: 'rgba(255,255,255,0.92)' },
  railOff: { backgroundColor: 'rgba(255,255,255,0.16)' },
  knob: {
    width: 24,
    height: 24,
    borderRadius: 12,
    transitionProperty: ['transform', 'backgroundColor'],
    transitionDuration: 240,
    transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
  },
  knobOn: { backgroundColor: '#000000', transform: [{ translateX: 20 }] },
  knobOff: { backgroundColor: 'rgba(255,255,255,0.72)', transform: [{ translateX: 0 }] },
});
