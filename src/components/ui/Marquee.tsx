import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { motion } from '@/theme';

/** Milliseconds for each point of the way: slow enough to read. */
const PACE = 26;
/** The text fades out in the margin to the left of it, so at rest its first letter is clear. */
const MARGIN = 18;
const FADE = 28;

interface Props {
  children: ReactNode;
  isActive: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * One line of text that may be longer than its place. It passes by once, so that it can be
 * read to the end, and may be pulled with a finger. Nothing moves when everything fits.
 */
export function Marquee({ children, isActive, style }: Props) {
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const shift = useSharedValue(0);
  const isStill = useReducedMotion();
  const [place, setPlace] = useState(0);
  const [line, setLine] = useState(0);
  const hidden = place === 0 ? 0 : Math.max(0, Math.ceil(line - place));

  useEffect(() => {
    if (!isActive || isStill || hidden === 0) return;
    const there = withTiming(hidden, { duration: 500 + hidden * PACE, easing: motion.easeInOut });
    const back = withTiming(0, { duration: 800, easing: motion.easeInOut });
    shift.set(withDelay(1600, withSequence(there, withDelay(1400, back))));
    return () => cancelAnimation(shift);
  }, [hidden, isActive, isStill, shift]);

  useAnimatedReaction(
    () => shift.get(),
    (x, before) => {
      if (before !== null && x !== before) scrollTo(scroll, x, 0, false);
    },
  );

  return (
    <Animated.ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      overScrollMode="never"
      fadingEdgeLength={{ start: MARGIN, end: hidden > 0 ? FADE : 0 }}
      style={[styles.line, style]}
      contentContainerStyle={[styles.text, hidden > 0 && styles.long]}
      scrollEnabled={hidden > 0}
      onLayout={({ nativeEvent }) => setPlace(nativeEvent.layout.width)}
      onContentSizeChange={setLine}
      onScrollBeginDrag={() => cancelAnimation(shift)}
    >
      {children}
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  line: { flexGrow: 0, marginLeft: -MARGIN },
  text: { paddingLeft: MARGIN },
  // The last letter comes out of the fading edge.
  long: { paddingRight: FADE },
});
