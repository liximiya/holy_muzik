import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { css, FadeIn } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { color } from '@/theme';

interface Props {
  size?: number;
  tint?: string;
  /** Nobody needs to see that something took a third of a second. */
  delayMs?: number;
  style?: StyleProp<ViewStyle>;
}

/** Something is loading: a piece of the ring runs around. */
export function Spinner({ size = 26, tint = color.secondary, delayMs = 300, style }: Props) {
  const line = Math.max(1.8, size * 0.045);
  const radius = (size - line) / 2;
  const length = 2 * Math.PI * radius;
  return (
    <Animated.View
      entering={FadeIn.delay(delayMs).duration(200)}
      pointerEvents="none"
      accessibilityRole="progressbar"
      style={[styles.box, style]}
    >
      <Animated.View style={[turns.turn, { width: size, height: size }]}>
        <Svg width={size} height={size}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={tint}
            strokeOpacity={0.16}
            strokeWidth={line}
            fill="none"
          />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={tint}
            strokeWidth={line}
            strokeLinecap="round"
            strokeDasharray={[length * 0.24, length]}
            fill="none"
          />
        </Svg>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({ box: { alignItems: 'center', justifyContent: 'center' } });

const turns = css.create({
  turn: {
    animationName: css.keyframes({
      from: { transform: [{ rotate: '0deg' }] },
      to: { transform: [{ rotate: '360deg' }] },
    }),
    animationDuration: 900,
    animationIterationCount: 'infinite',
    animationTimingFunction: 'linear',
  },
});
