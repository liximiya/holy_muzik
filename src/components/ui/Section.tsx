import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { color, GUTTER, size } from '@/theme';

import { ChevronRight } from './icons';
import { Text } from './Text';

interface Props {
  title: string;
  /** Opens the whole list. */
  onPress?: () => void;
  action?: ReactNode;
}

export function SectionTitle({ title, onPress, action }: Props) {
  const heading = (
    <Text variant="title" accessibilityRole="header" numberOfLines={1} style={styles.title}>
      {title}
    </Text>
  );
  if (!onPress) {
    return (
      <View style={styles.row}>
        {heading}
        {action}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      android_ripple={{ color: color.pressed }}
      onPress={onPress}
      style={styles.row}
    >
      {heading}
      <ChevronRight size={20} color={color.secondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: size.touch,
    paddingHorizontal: GUTTER,
    gap: 12,
  },
  title: { flex: 1 },
});
