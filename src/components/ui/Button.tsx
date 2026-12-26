import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { color, radius } from '@/theme';

import { Glass } from './Glass';
import type { Icon as IconType } from './icons';
import { Spinner } from './Spinner';
import { Text } from './Text';
import { Touchable, type TouchableProps } from './Touchable';

interface Props extends Omit<TouchableProps, 'children' | 'style'> {
  title: string;
  icon?: IconType;
  kind?: 'primary' | 'glass';
  isBusy?: boolean;
  style?: StyleProp<ViewStyle>;
}

const HEIGHT = 48;

export function Button({
  title,
  icon: Icon,
  kind = 'glass',
  isBusy = false,
  disabled,
  style,
  ...props
}: Props) {
  // A bright button that cannot be pressed would only draw the eye to itself.
  const isBright = kind === 'primary' && (!disabled || isBusy);
  const tint = isBright ? color.ink : color.text;
  return (
    <Touchable
      {...props}
      disabled={disabled || isBusy}
      style={[styles.button, isBright && styles.primary, style]}
    >
      {!isBright && <Glass radius={HEIGHT / 2} milk={0.17} />}
      {isBusy ? (
        <Spinner size={22} tint={tint} delayMs={0} />
      ) : (
        Icon && <Icon size={19} color={tint} strokeWidth={2.1} />
      )}
      <Text variant="label" numberOfLines={1} style={[styles.title, { color: tint }]}>
        {title}
      </Text>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: HEIGHT,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  title: { flexShrink: 1 },
  primary: { backgroundColor: color.text },
});
