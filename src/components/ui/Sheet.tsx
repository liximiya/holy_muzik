import { ZoneView } from 'holy-player';
import { useEffect, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { useT } from '@/i18n';
import { useLook } from '@/services/player/look';
import { color, motion, radius } from '@/theme';

import { Glass } from './Glass';

interface Props {
  children: ReactNode;
  isClosing: boolean;
  /** The user wants to close it. */
  onClose: () => void;
  /** It has slid away. */
  onClosed: () => void;
}

/** Air between the glass and the edges of the screen. */
const AIR = 8;

/** A piece of glass that comes from below. Follows the finger and leaves with its speed. */
export function Sheet({ children, isClosing, onClose, onClosed }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const surface = useLook((state) => state.surface);
  const keyboard = useKeyboardHeight();
  const bottom = Math.max(insets.bottom, AIR) + keyboard;
  const height = useSharedValue(0);
  const shown = useSharedValue(0);
  const drag = useSharedValue(0);

  useEffect(() => {
    if (!isClosing) return;
    shown.set(
      withTiming(0, { duration: 220, easing: motion.easeOut }, (isFinished) => {
        if (isFinished) scheduleOnRN(onClosed);
      }),
    );
  }, [isClosing, onClosed, shown]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose]);

  const pan = usePanGesture({
    activeOffsetY: [-1000, 8],
    onUpdate: (event) => {
      'worklet';
      drag.set(Math.max(0, event.translationY));
    },
    onDeactivate: (event) => {
      'worklet';
      if (drag.get() + event.velocityY * 0.15 > height.get() * 0.45) {
        scheduleOnRN(onClose);
      } else {
        drag.set(withSpring(0, { ...motion.settle, velocity: event.velocityY }));
      }
    },
  });

  const panel = useAnimatedStyle(() => ({
    opacity: height.get() === 0 ? 0 : 1,
    transform: [{ translateY: (1 - shown.get()) * (height.get() + bottom) + drag.get() }],
  }));
  const shade = useAnimatedStyle(() => ({
    opacity: shown.get() * (1 - Math.min(1, drag.get() / Math.max(1, height.get()))),
  }));

  return (
    <ZoneView style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, styles.shade, shade]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.cancel')}
          // A remote has its own button for this.
          focusable={false}
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      {/* Its place under the finger belongs to the outer view, its height to the inner one. */}
      <Animated.View
        pointerEvents="box-none"
        style={[StyleSheet.absoluteFill, styles.place, { paddingBottom: bottom }, panel]}
      >
        <GestureDetector gesture={pan}>
          <Animated.View
            layout={LinearTransition.duration(320).easing(motion.easeOut)}
            onLayout={({ nativeEvent }) => {
              const isFirst = height.get() === 0;
              height.set(nativeEvent.layout.height);
              if (isFirst) shown.set(withSpring(1, motion.sheet));
            }}
            style={styles.panel}
          >
            <Glass radius={radius.sheet} isOver tint={surface} depth={0.58} milk={0.1} blur={26} />
            <View style={styles.handle} />
            {children}
          </Animated.View>
        </GestureDetector>
      </Animated.View>
    </ZoneView>
  );
}

const styles = StyleSheet.create({
  shade: { backgroundColor: 'rgba(0,0,0,0.42)' },
  place: { justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: AIR },
  panel: { maxHeight: '90%', maxWidth: 560, width: '100%', paddingBottom: 12 },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginTop: 9,
    marginBottom: 6,
    backgroundColor: color.faint,
  },
});
