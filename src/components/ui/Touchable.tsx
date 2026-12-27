import HolyPlayer from 'holy-player';
import { useRef, type ReactNode } from 'react';
import {
  findNodeHandle,
  Pressable,
  StyleSheet,
  type HostInstance,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

export interface TouchableProps extends Omit<PressableProps, 'style' | 'children' | 'ref'> {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** How far it sinks. Large things need less. */
  pressedScale?: number;
}

/**
 * A button that gives in slightly under the finger. Android itself moves the one that is touched: there
 * may be a hundred of them on a page, and an animation made ready for each would hold the page up.
 */
export function Touchable({
  children,
  style,
  pressedScale = 0.97,
  onPressIn,
  onPressOut,
  disabled,
  ...props
}: TouchableProps) {
  const button = useRef<HostInstance>(null);
  return (
    <Pressable
      ref={button}
      accessibilityRole="button"
      disabled={disabled}
      {...props}
      onPressIn={(event) => {
        const tag = findNodeHandle(button.current);
        if (tag) HolyPlayer.sink(tag, pressedScale);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        const tag = findNodeHandle(button.current);
        if (tag) HolyPlayer.rise(tag);
        onPressOut?.(event);
      }}
      style={[style, disabled && styles.off]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({ off: { opacity: 0.4 } });
