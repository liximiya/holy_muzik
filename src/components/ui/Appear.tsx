import { AppearView } from 'holy-player';
import type { ViewProps } from 'react-native';

interface Props extends ViewProps {
  /** How far from its place it starts, in dp: a positive `y` is below it. */
  x?: number;
  y?: number;
  duration?: number;
  delay?: number;
}

/**
 * Fades in when it comes into being. What has to fade out as well stands inside an `Animated.View`
 * with `exiting`: Android and Reanimated must not move the same view.
 */
export function Appear({ x = 0, y = 0, duration = 260, delay = 0, ...rest }: Props) {
  return <AppearView fromX={x} fromY={y} duration={duration} delay={delay} {...rest} />;
}
