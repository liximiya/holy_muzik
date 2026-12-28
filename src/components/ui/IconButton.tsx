import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { useLook } from '@/services/player/look';
import { color, size } from '@/theme';

import { Glass } from './Glass';
import type { Icon as IconType } from './icons';
import { Touchable, type TouchableProps } from './Touchable';

interface Props extends Omit<TouchableProps, 'children' | 'style'> {
  icon: IconType;
  /** Read aloud by a screen reader: an icon alone says nothing to it. */
  label: string;
  iconSize?: number;
  tint?: string;
  isFilled?: boolean;
  /** A round piece of glass. */
  isRaised?: boolean;
  /** That glass hangs over something that scrolls. */
  isOver?: boolean;
  /** A round button that is switched on is white. */
  isOn?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Of a round glass button. */
export const RAISED = 44;

export function IconButton({
  icon: Icon,
  label,
  iconSize = 24,
  tint = color.text,
  isFilled = false,
  isRaised = false,
  isOver = false,
  isOn = false,
  style,
  ...props
}: Props) {
  return (
    <Touchable
      accessibilityLabel={label}
      pressedScale={0.9}
      hitSlop={4}
      {...props}
      style={[styles.button, isRaised && styles.raised, isOn && styles.on, style]}
    >
      {isRaised && !isOn && <Disc isOver={isOver} />}
      <Icon size={iconSize} color={isOn ? color.ink : tint} isFilled={isFilled} />
    </Touchable>
  );
}

function Disc({ isOver }: { isOver: boolean }) {
  const surface = useLook((state) => state.surface);
  return (
    <Glass radius={RAISED / 2} isOver={isOver} tint={isOver ? surface : undefined} milk={0.17} blur={10} />
  );
}

const styles = StyleSheet.create({
  button: { width: size.touch, height: size.touch, alignItems: 'center', justifyContent: 'center' },
  raised: { width: RAISED, height: RAISED },
  on: { borderRadius: RAISED / 2, backgroundColor: color.text },
});
