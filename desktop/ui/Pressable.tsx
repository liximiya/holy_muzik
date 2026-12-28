import type { MouseEvent } from 'react';
import { StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Original from 'react-native-web/dist/exports/Pressable';

/** A disabled button still lies over what is under it. */
const OFF = { pointerEvents: 'auto', cursor: 'default' } as unknown as ViewStyle;

/** A hand that moved farther than this was pulling, not pressing. */
const STEADY = 6;
let pressedBy: unknown = null;

/** A button for a mouse: it lights up under the pointer, and its right button is what a long press is on a phone. */
export default function Pressable({
  android_ripple,
  onLongPress,
  style,
  disabled,
  ...props
}: PressableProps) {
  const onContextMenu = (event: MouseEvent) => {
    if (!onLongPress || disabled) return;
    event.preventDefault();
    event.stopPropagation();
    onLongPress(event as never);
  };
  // What scrolls by itself, as the words of a song do, may leave the pointer between the press and the
  // release, and the browser would not call that a click.
  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0 || disabled || !props.onPress || pressedBy === event.nativeEvent) return;
    pressedBy = event.nativeEvent;
    const { clientX, clientY, currentTarget } = event;
    let isClicked = false;
    const onClick = ({ target }: globalThis.MouseEvent) => {
      isClicked = currentTarget.contains(target as Node);
    };
    window.addEventListener('click', onClick, { capture: true, once: true });
    const onUp = (up: globalThis.MouseEvent) => {
      const isSteady = Math.hypot(up.clientX - clientX, up.clientY - clientY) < STEADY;
      setTimeout(() => {
        window.removeEventListener('click', onClick, { capture: true });
        if (isSteady && !isClicked && currentTarget.isConnected) props.onPress?.(event as never);
      });
    };
    window.addEventListener('mouseup', onUp, { capture: true, once: true });
  };
  const look = typeof style === 'function' ? undefined : (StyleSheet.flatten(style) as ViewStyle | undefined);
  const isRow = !!android_ripple && !look?.borderRadius;
  return (
    <Original
      {...props}
      aria-selected={props.accessibilityState?.selected}
      disabled={disabled}
      onLongPress={onLongPress}
      onContextMenu={onContextMenu}
      onMouseDown={onMouseDown}
      dataSet={{ press: isRow ? 'row' : android_ripple ? 'wide' : 'small' }}
      style={[style as StyleProp<ViewStyle>, disabled && OFF]}
    />
  );
}
