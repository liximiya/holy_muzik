import { Pressable, StyleSheet, View } from 'react-native';

import { color } from '@/theme';

import { Cover } from './Cover';
import { Check, type Icon as IconType } from './icons';
import { Text } from './Text';

interface Props {
  icon?: IconType;
  /** Instead of an icon: the cover of a playlist, or null if it has none. */
  cover?: string | null;
  /** The cover is a photo of somebody. */
  isRound?: boolean;
  title: string;
  note?: string;
  isFilled?: boolean;
  isSelected?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

const COVER = 46;

export function MenuItem({
  icon: Icon,
  cover,
  isRound = false,
  title,
  note,
  isFilled = false,
  isSelected,
  disabled = false,
  onPress,
}: Props) {
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityState={{ selected: isSelected, disabled }}
      disabled={disabled}
      android_ripple={{ color: color.pressed }}
      onPress={onPress}
      style={[styles.item, cover !== undefined && styles.tall, disabled && styles.disabled]}
    >
      {cover !== undefined && <Cover url={cover} size={COVER} isFace={isRound} />}
      {Icon && <Icon size={24} color={color.text} isFilled={isFilled} />}
      <View style={styles.names}>
        <Text numberOfLines={1}>{title}</Text>
        {note && (
          <Text variant="caption" tone="secondary" numberOfLines={2}>
            {note}
          </Text>
        )}
      </View>
      {isSelected && <Check size={21} color={color.text} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  item: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    paddingHorizontal: 22,
    paddingVertical: 5,
  },
  tall: { minHeight: 62, gap: 14 },
  names: { flex: 1, gap: 1 },
  disabled: { opacity: 0.4 },
});
