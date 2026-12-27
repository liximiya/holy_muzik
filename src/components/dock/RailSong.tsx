import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { useDrag } from '@/components/player/useDrag';
import { TrackCover } from '@/components/ui/TrackCover';
import { artistName, useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { openness, openPlayer, releasePlayer, setOpen, showPlayer } from '@/store/playerView';
import { size } from '@/theme';

import { Level, MINI_COVER_RADIUS } from './MiniPlayer';

/** The song where its name has no room: at the side of a low screen. */
export const RailSong = memo(function RailSong({ track, travel }: { track: Track; travel: number }) {
  const t = useT();
  const drag = useDrag({
    value: openness,
    travel,
    direction: 'up',
    onStart: showPlayer,
    release: releasePlayer,
    onEnd: setOpen,
  });
  // As soon as the player starts to open, its own cover takes off from this very place.
  const cover = useAnimatedStyle(() => ({ opacity: openness.get() > 0.001 ? 0 : 1 }));
  return (
    <GestureDetector gesture={drag}>
      <View style={styles.fill}>
        <Level length={size.mini} isUpright />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('player.open')}: ${track.title}, ${artistName(track, t)}`}
          onPress={() => openPlayer()}
          style={styles.button}
        >
          <Animated.View style={cover}>
            <TrackCover track={track} size={size.miniCover} radius={MINI_COVER_RADIUS} />
          </Animated.View>
        </Pressable>
      </View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  button: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
