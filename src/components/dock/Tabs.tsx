import { useRouter, useSegments, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { css, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { Glass } from '@/components/ui/Glass';
import { Home, Library, Search, type Icon } from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import { useT, type MessageKey } from '@/i18n';
import { pressTab } from '@/store/tabPress';
import { color, size } from '@/theme';

interface Tab {
  segment: string | undefined;
  href: Href;
  title: MessageKey;
  icon: Icon;
}

const TABS: readonly Tab[] = [
  { segment: undefined, href: '/', title: 'tab.home', icon: Home },
  { segment: 'search', href: '/search', title: 'tab.search', icon: Search },
  { segment: 'library', href: '/library', title: 'tab.library', icon: Library },
];

const INSET = 5;
/** Of the tabs one above another: a rounder glass would cut the longest of the names. */
export const RAIL_CORNER = 28;

interface Props {
  width: number;
  height: number;
  /** One above another. */
  isUpright: boolean;
}

/** Three tabs. A drop of clearer glass lies under the open one and flows over to the next. */
export function Tabs({ width, height, isUpright }: Props) {
  const t = useT();
  const router = useRouter();
  const segments: readonly string[] = useSegments();

  // On a screen opened from a tab that tab stays lit.
  const isOnTab = segments[0] === '(tabs)';
  const [active, setActive] = useState(0);
  const current = isOnTab ? TABS.findIndex((tab) => tab.segment === segments[1]) : active;
  if (current >= 0 && current !== active) setActive(current);

  // Its front edge hurries and its back edge lags behind: between two tabs the drop is long.
  const front = useSharedValue(active);
  const back = useSharedValue(active);
  useEffect(() => {
    front.set(withSpring(active, { duration: 300, dampingRatio: 0.78 }));
    back.set(withSpring(active, { duration: 460, dampingRatio: 0.86 }));
  }, [active, back, front]);

  const step = ((isUpright ? height : width) - INSET * 2) / TABS.length;
  const drop = useAnimatedStyle(() => {
    const stretch = Math.min(0.55, Math.abs(front.get() - back.get()));
    const way = ((front.get() + back.get()) / 2) * step;
    const long = 1 + stretch * 0.62;
    const thin = 1 - stretch * 0.26;
    return {
      transform: [
        isUpright ? { translateY: way } : { translateX: way },
        { scaleX: isUpright ? thin : long },
        { scaleY: isUpright ? long : thin },
      ],
    };
  });
  const place = isUpright
    ? { width: width - INSET * 2, height: step }
    : { width: step, height: height - INSET * 2 };
  const corner = isUpright ? RAIL_CORNER - INSET : size.tabs / 2 - INSET;

  return (
    <View accessibilityRole="tablist" style={[styles.row, isUpright && styles.column]}>
      <Animated.View style={[styles.drop, place, drop]} pointerEvents="none">
        <Glass radius={corner} milk={0.2} rim={0.75} />
      </Animated.View>
      {TABS.map(({ href, title, icon: TabIcon }, index) => {
        const isActive = index === active;
        return (
          <Pressable
            key={title}
            accessibilityRole="tab"
            accessibilityLabel={t(title)}
            accessibilityState={{ selected: isActive }}
            onPress={() => {
              if (!isOnTab) router.dismissTo(href);
              else if (isActive) pressTab(index);
              else router.navigate(href);
            }}
            style={[styles.tab, { borderRadius: corner }]}
          >
            <Animated.View style={[icons.icon, isActive ? icons.active : icons.inactive]}>
              <TabIcon size={25} color={color.text} isFilled={isActive} strokeWidth={isActive ? 2.1 : 1.8} />
              <Text variant="micro" numberOfLines={1} maxFontSizeMultiplier={isUpright ? 1 : 1.1}>
                {t(title)}
              </Text>
            </Animated.View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', padding: INSET },
  column: { flexDirection: 'column' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  drop: { position: 'absolute', left: INSET, top: INSET, transformOrigin: 'center' },
});

const icons = css.create({
  icon: {
    alignItems: 'center',
    gap: 2,
    transitionProperty: ['opacity', 'transform'],
    transitionDuration: 280,
    transitionTimingFunction: 'ease-out',
  },
  active: { opacity: 1, transform: [{ scale: 1 }] },
  inactive: { opacity: 0.72, transform: [{ scale: 0.95 }] },
});
