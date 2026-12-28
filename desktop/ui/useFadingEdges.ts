import { useState } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/** Lets the edges of a page fade only where there is more of it. Returns what an `Animated.ScrollView` needs. */
export function useFadingEdges(length: number) {
  const [place, setPlace] = useState(0);
  const [whole, setWhole] = useState(0);
  const [offset, setOffset] = useState(0);
  const start = Math.round(Math.min(length, Math.max(0, offset)));
  const end = Math.round(Math.min(length, Math.max(0, whole - place - offset)));
  return {
    style: { maskImage: fade(start, end) } as object,
    onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) =>
      setOffset(nativeEvent.contentOffset.y),
    scrollEventThrottle: 16,
    onLayout: ({ nativeEvent }: LayoutChangeEvent) => setPlace(nativeEvent.layout.height),
    onContentSizeChange: (_: number, height: number) => setWhole(height),
  };
}

/** As Android fades the edges of what scrolls. */
export function fade(start: number, end: number, isAcross = false): string | undefined {
  if (start <= 0 && end <= 0) return undefined;
  return `linear-gradient(${isAcross ? 'to right' : 'to bottom'}, transparent, #000 ${start}px, #000 calc(100% - ${end}px), transparent)`;
}
