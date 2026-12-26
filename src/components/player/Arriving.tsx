import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';

interface Props {
  children: ReactNode;
  /** What brings it: the opening of the player or of the words. */
  by: SharedValue<number>;
  /** At which part of the way it starts, 0…1. Things that start one after another come one after another. */
  at: number;
  /** How far from its place it starts, in points. */
  from?: number;
  style?: StyleProp<ViewStyle>;
}

/** Comes to its place while something opens, and goes back the same way under the finger. */
export function Arriving({ children, by, at, from = 48, style }: Props) {
  const moving = useAnimatedStyle(() => {
    const part = interpolate(by.get(), [at, Math.min(1, at + 0.42)], [0, 1], Extrapolation.CLAMP);
    return { opacity: part, transform: [{ translateY: (1 - part) * from }] };
  });
  return (
    <Animated.View pointerEvents="box-none" style={[style, moving]}>
      {children}
    </Animated.View>
  );
}
