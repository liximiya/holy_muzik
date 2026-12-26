import * as Haptics from 'expo-haptics';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { toggleLike, useIsLiked } from '@/store/likes';
import { color, motion } from '@/theme';

import { IconButton } from './IconButton';
import { Heart } from './icons';

/** The heart jumps, and a ring of light runs away from it. */
export function LikeButton({ track, iconSize = 26 }: { track: Track; iconSize?: number }) {
  const t = useT();
  const isLiked = useIsLiked(track.id);
  const beat = useSharedValue(1);
  const wave = useSharedValue(1);

  const press = () => {
    void Haptics.selectionAsync();
    void toggleLike(track);
    if (isLiked) return;
    beat.set(withSequence(withTiming(0.72, { duration: 90 }), withSpring(1, motion.lively)));
    wave.set(0);
    wave.set(withTiming(1, { duration: 520, easing: motion.easeOut }));
  };

  const heart = useAnimatedStyle(() => ({ transform: [{ scale: beat.get() }] }));
  const ring = useAnimatedStyle(() => ({
    opacity: 1 - wave.get(),
    transform: [{ scale: 0.35 + 0.95 * wave.get() }],
  }));
  return (
    <View>
      <Animated.View pointerEvents="none" style={[styles.ring, ring]} />
      <Animated.View style={heart}>
        <IconButton
          icon={Heart}
          label={t(isLiked ? 'track.unlike' : 'track.like')}
          accessibilityState={{ selected: isLiked }}
          iconSize={iconSize}
          isFilled={isLiked}
          tint={isLiked ? color.text : color.secondary}
          onPress={press}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { ...StyleSheet.absoluteFill, borderRadius: 40, borderWidth: 2, borderColor: color.text },
});
