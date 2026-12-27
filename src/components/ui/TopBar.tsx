import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { css } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/i18n';
import { device } from '@/lib/device';
import { useLook } from '@/services/player/look';

import { Glass } from './Glass';
import { IconButton, RAISED } from './IconButton';
import { ChevronLeft } from './icons';
import { Text } from './Text';

/** A page with a large name of its own begins below the way back. The remote of a television has a button for that. */
export const BELOW_BAR = device.isTv ? 0 : 52;

interface Props {
  title: string;
  /** The large name on the page has scrolled away, and this one takes its place. A page without one leaves it out. */
  isScrolled?: boolean;
  /** A button at the other end. */
  corner?: ReactNode;
}

/** The way back, a round piece of glass over the page, and its name in another one. */
export function TopBar({ title, isScrolled, corner }: Props) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const surface = useLook((state) => state.surface);
  // A name alone in the middle of a television would be in the way.
  const isNamed = isScrolled === undefined || (isScrolled && !device.isTv);
  return (
    <View style={[styles.bar, { paddingTop: insets.top + 6 }]} pointerEvents="box-none">
      {device.isTv ? (
        <View style={styles.corner} />
      ) : (
        <IconButton
          icon={ChevronLeft}
          label={t('common.back')}
          isRaised
          isOver
          onPress={() => router.back()}
        />
      )}
      <View style={styles.middle} pointerEvents="none">
        <Animated.View
          importantForAccessibility="no-hide-descendants"
          style={[styles.name, fades.fade, isNamed ? fades.shown : fades.hidden]}
        >
          <Glass radius={RAISED / 2} isOver tint={surface} depth={0.4} milk={0.12} />
          <Text variant="label" numberOfLines={1}>
            {title}
          </Text>
        </Animated.View>
      </View>
      {corner || <View style={styles.corner} />}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  middle: { flex: 1, alignItems: 'center', paddingHorizontal: 10 },
  name: { height: RAISED, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 20 },
  corner: { width: RAISED, height: RAISED },
});

const fades = css.create({
  fade: {
    transitionProperty: ['opacity', 'transform'],
    transitionDuration: 260,
    transitionTimingFunction: 'ease-out',
  },
  shown: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
  hidden: { opacity: 0, transform: [{ translateY: 14 }, { scale: 0.92 }] },
});
