import { ArrowsView, EdgeView } from 'holy-player';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent, type LayoutChangeEvent } from 'react-native';
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { useFromUI } from '@/hooks/useFromUI';
import { color, motion } from '@/theme';

interface Props {
  /** 0…1 */
  value: number;
  label: string;
  /** The value in words for a screen reader. */
  describe?: (value: number) => string;
  /** Called while dragging with the value under the finger, and with null when it is released. */
  onPreview?: (value: number | null) => void;
  onChange: (value: number) => void;
  /** How much one swipe of a screen reader changes, or one press of an arrow. */
  step?: number;
  /** The glow around the dot. */
  glow?: string;
}

const KNOB = 11;
const RAIL = 3.5;

/** A finger may miss the thin line. The start of a song is right at the edge of the screen. */
const MISS = { horizontal: 28, vertical: 8 };

/** Farther than this the dot does not hop but glides: a new song, a seek from somewhere else. */
const HOP = 0.015;

/** Arrows are pressed several times in a row, and only the last place counts. */
const STILL_MS = 380;

/** A thin line of light with a glowing dot. Under the finger the line thickens and the dot grows. */
export function Slider({
  value,
  label,
  describe,
  onPreview,
  onChange,
  step = 0.05,
  glow = color.light,
}: Props) {
  const [width, setWidth] = useState(0);
  const isDragging = useSharedValue(false);
  const at = useSharedValue(value);
  const grip = useSharedValue(0);

  /** Where the arrows have brought it, until they rest. */
  const aim = useRef<number | null>(null);
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(resting.current), []);

  useEffect(() => {
    // The finger is stronger than the music.
    if (isDragging.get() || aim.current !== null) return;
    const isFar = Math.abs(value - at.get()) > HOP;
    at.set(isFar ? withTiming(value, { duration: 280, easing: motion.easeOut }) : value);
  }, [at, isDragging, value]);

  const preview = useFromUI((next: number) => onPreview?.(next));
  const finish = useFromUI((next: number) => {
    onChange(next);
    onPreview?.(null);
  });

  const pan = usePanGesture({
    hitSlop: MISS,
    activeOffsetX: [-4, 4],
    failOffsetY: [-14, 14],
    onActivate: () => {
      'worklet';
      isDragging.set(true);
      grip.set(withSpring(1, motion.lively));
    },
    onUpdate: (event) => {
      'worklet';
      const next = Math.min(1, Math.max(0, event.x / width));
      // JavaScript hears only about visible steps, not about every frame.
      if (Math.round(next * 200) !== Math.round(at.get() * 200)) preview(next);
      at.set(next);
    },
    onDeactivate: () => {
      'worklet';
      finish(at.get());
      grip.set(withTiming(0, { duration: motion.quick, easing: motion.easeOut }));
      isDragging.set(false);
    },
  });
  const tap = useTapGesture({
    hitSlop: MISS,
    onDeactivate: (event) => {
      'worklet';
      if (event.canceled) return;
      const next = Math.min(1, Math.max(0, event.x / width));
      at.set(withTiming(next, { duration: motion.quick, easing: motion.easeOut }));
      finish(next);
    },
  });
  const gesture = useExclusiveGestures(pan, tap);

  // Only transforms: the layout is not touched however long the song is.
  const rail = useAnimatedStyle(() => ({ transform: [{ scaleY: 1 + 0.9 * grip.get() }] }));
  const fill = useAnimatedStyle(() => ({
    transform: [{ translateX: (at.get() - 1) * width }, { scaleY: 1 + 0.9 * grip.get() }],
  }));
  const knob = useAnimatedStyle(() => ({
    transform: [{ translateX: at.get() * width - KNOB / 2 }, { scale: 1 + 0.7 * grip.get() }],
  }));

  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1;
    onChange(Math.min(1, Math.max(0, value + direction * step)));
  };

  const onArrow = (by: number) => {
    const next = Math.min(1, Math.max(0, (aim.current ?? value) + by * step));
    aim.current = next;
    at.set(withTiming(next, { duration: motion.quick, easing: motion.easeOut }));
    onPreview?.(next);
    clearTimeout(resting.current);
    resting.current = setTimeout(() => {
      aim.current = null;
      onChange(next);
      onPreview?.(null);
    }, STILL_MS);
  };

  // By steps: a moving position would otherwise be announced twice a second.
  const spoken = Math.round(value / step) * step;

  return (
    <ArrowsView onStep={({ nativeEvent }) => onArrow(nativeEvent.by)}>
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ min: 0, max: 100, now: Math.round(spoken * 100), text: describe?.(spoken) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={onAccessibilityAction}
          onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
          style={styles.touchArea}
        >
          <EdgeView pointerEvents="none" style={styles.edges} />
          <View style={styles.window}>
            <Animated.View style={[styles.rail, rail]} />
            <Animated.View style={[styles.rail, styles.fill, fill]} />
          </View>
          <Animated.View style={[styles.knob, { boxShadow: `0 0 14 3 ${glow}` }, knob]} />
        </View>
      </GestureDetector>
    </ArrowsView>
  );
}

const styles = StyleSheet.create({
  touchArea: { height: 32, justifyContent: 'center' },
  edges: {
    position: 'absolute',
    top: -MISS.vertical,
    bottom: -MISS.vertical,
    left: -MISS.horizontal,
    right: -MISS.horizontal,
  },
  window: { height: RAIL * 2.2, justifyContent: 'center', overflow: 'hidden', borderRadius: RAIL },
  rail: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: RAIL,
    borderRadius: RAIL,
    backgroundColor: color.faint,
  },
  fill: { backgroundColor: color.text },
  knob: {
    position: 'absolute',
    left: 0,
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    backgroundColor: color.text,
  },
});
