import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDock } from '@/hooks/useDock';
import { useT } from '@/i18n';
import { device } from '@/lib/device';
import { useToast } from '@/lib/toast';
import { useLook } from '@/services/player/look';
import { usePlayerView } from '@/store/playerView';
import { motion } from '@/theme';

import { Appear } from './Appear';
import { Glass } from './Glass';
import { Text } from './Text';

const VISIBLE_MS = 2600;
/** A message longer than this many letters stays for so long more with each of them. */
const SHORT = 30;
const LETTER_MS = 120;
const RADIUS = 23;

/** A short message: above the dock, and over the open player or on a television at the top, where it covers no buttons. */
export function ToastHost() {
  const t = useT();
  const toast = useToast((state) => state.toast);
  const { shown } = useDock();
  const surface = useLook((state) => state.surface);
  const insets = useSafeAreaInsets();
  const isPlayerOpen = usePlayerView((state) => state.isOpen);
  const isAtTop = isPlayerOpen || device.isTv;
  const words = toast && t(toast.key, toast.params);
  const time = VISIBLE_MS + Math.max(0, (words?.length ?? 0) - SHORT) * LETTER_MS;

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => useToast.setState({ toast: null }), time);
    return () => clearTimeout(timer);
  }, [toast, time]);

  if (!toast) return null;
  return (
    <Animated.View
      key={toast.id}
      accessibilityLiveRegion="polite"
      pointerEvents="none"
      exiting={FadeOut.duration(motion.quick)}
      style={[styles.place, isAtTop ? { top: insets.top + 6 } : { bottom: shown + 12 }]}
    >
      <Appear y={isAtTop ? -25 : 25} duration={motion.quick} style={styles.toast}>
        <Glass radius={RADIUS} isOver tint={surface} depth={0.5} />
        <Text variant="label" align="center" numberOfLines={2}>
          {words}
        </Text>
      </Appear>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', alignSelf: 'center', maxWidth: '88%' },
  toast: { paddingHorizontal: 20, paddingVertical: 13 },
});
