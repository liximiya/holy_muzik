import type { LayoutChangeEvent } from 'react-native';
import {
  useAnimatedProps,
  useAnimatedScrollHandler,
  useDerivedValue,
  useSharedValue,
} from 'react-native-reanimated';

/**
 * Lets the edges of a page fade only where there is more of it. React Native would dim both of them
 * all the time, even if everything fits. Returns what an `Animated.ScrollView` needs.
 */
export function useFadingEdges(length: number) {
  const place = useSharedValue(0);
  const whole = useSharedValue(0);
  const offset = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler(({ contentOffset }) => offset.set(contentOffset.y));

  const above = useDerivedValue(() => Math.round(Math.min(length, Math.max(0, offset.get()))));
  const below = useDerivedValue(() =>
    Math.round(Math.min(length, Math.max(0, whole.get() - place.get() - offset.get()))),
  );
  const animatedProps = useAnimatedProps(() => ({
    fadingEdgeLength: { start: above.get(), end: below.get() },
  }));

  return {
    animatedProps,
    onScroll,
    scrollEventThrottle: 16,
    onLayout: ({ nativeEvent }: LayoutChangeEvent) => place.set(nativeEvent.layout.height),
    onContentSizeChange: (_: number, height: number) => whole.set(height),
  };
}
