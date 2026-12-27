import { FIRST } from 'holy-player';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, type LayoutRectangle } from 'react-native';
import Animated, { css, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { color, GUTTER, size, typography } from '@/theme';

import { Glass } from './Glass';

interface Props<T extends string> {
  items: readonly { value: T; title: string }[];
  value: T;
  onChange: (value: T) => void;
}

const HEIGHT = 40;
const GLIDE = { duration: 380, dampingRatio: 0.8 } as const;

/** Parts of a screen as words. A drop of glass lies under the open one and flows over to the next. */
export function Pivots<T extends string>({ items, value, onChange }: Props<T>) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [places, setPlaces] = useState<Partial<Record<T, LayoutRectangle>>>({});
  const place = places[value];
  const x = useSharedValue(0);
  const width = useSharedValue(0);

  useEffect(() => {
    if (!place) return;
    const isFirst = width.get() === 0;
    x.set(isFirst ? place.x : withSpring(place.x, GLIDE));
    width.set(isFirst ? place.width : withSpring(place.width, GLIDE));
    scroll.current?.scrollTo({ x: Math.max(0, place.x - 80), animated: !isFirst });
  }, [place, width, x]);

  const drop = useAnimatedStyle(() => ({
    opacity: width.get() > 0 ? 1 : 0,
    width: width.get(),
    transform: [{ translateX: x.get() }],
  }));
  return (
    <ScrollView
      ref={scroll}
      horizontal
      accessibilityRole="tablist"
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      fadingEdgeLength={{ start: 0, end: 36 }}
      style={styles.strip}
      contentContainerStyle={styles.content}
    >
      <Animated.View pointerEvents="none" style={[styles.drop, drop]}>
        <Glass radius={HEIGHT / 2} milk={0.2} />
      </Animated.View>
      {items.map((item) => (
        <Pressable
          key={item.value}
          nativeID={item.value === value ? FIRST : undefined}
          accessibilityRole="tab"
          accessibilityState={{ selected: item.value === value }}
          onLayout={({ nativeEvent: { layout } }) =>
            setPlaces((known) => ({ ...known, [item.value]: layout }))
          }
          onPress={() => onChange(item.value)}
          style={styles.item}
        >
          <Animated.Text
            maxFontSizeMultiplier={1.2}
            style={[words.word, item.value === value ? words.open : words.closed]}
          >
            {item.title}
          </Animated.Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  strip: { flexGrow: 0 },
  content: { paddingHorizontal: GUTTER - 6 },
  item: {
    minHeight: size.touch,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: size.touch / 2,
  },
  drop: { position: 'absolute', left: 0, top: (size.touch - HEIGHT) / 2, height: HEIGHT },
});

const words = css.create({
  word: {
    ...typography.label,
    color: color.text,
    transitionProperty: 'opacity',
    transitionDuration: 220,
    transitionTimingFunction: 'ease-out',
  },
  open: { opacity: 1 },
  closed: { opacity: 0.72 },
});
