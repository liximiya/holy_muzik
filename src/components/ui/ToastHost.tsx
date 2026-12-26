import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { FadeInDown, FadeInUp, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDock } from '@/hooks/useDock';
import { useT } from '@/i18n';
import { useToast } from '@/lib/toast';
import { useLook } from '@/services/player/look';
import { usePlayerView } from '@/store/playerView';
import { motion } from '@/theme';

import { Glass } from './Glass';
import { Text } from './Text';

const VISIBLE_MS = 2600;
const RADIUS = 23;

/** A short message: above the dock, and over the open player at the top, where it covers no buttons. */
export function ToastHost() {
  const t = useT();
  const toast = useToast((state) => state.toast);
  const { shown } = useDock();
  const surface = useLook((state) => state.surface);
  const insets = useSafeAreaInsets();
  const isPlayerOpen = usePlayerView((state) => state.isOpen);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => useToast.setState({ toast: null }), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;
  return (
    <Animated.View
      key={toast.id}
      accessibilityLiveRegion="polite"
      pointerEvents="none"
      entering={(isPlayerOpen ? FadeInUp : FadeInDown).duration(motion.quick).easing(motion.easeOut)}
      exiting={FadeOut.duration(motion.quick)}
      style={[styles.toast, isPlayerOpen ? { top: insets.top + 6 } : { bottom: shown + 12 }]}
    >
      <Glass radius={RADIUS} isOver tint={surface} depth={0.5} />
      <Text variant="label" align="center" numberOfLines={2}>
        {t(toast.key, toast.params)}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '88%',
    paddingHorizontal: 20,
    paddingVertical: 13,
  },
});
