import { memo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { PlayButton } from '@/components/player/Transport';
import { useDrag } from '@/components/player/useDrag';
import { Appear } from '@/components/ui/Appear';
import { IconButton } from '@/components/ui/IconButton';
import { Next } from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import { TrackCover } from '@/components/ui/TrackCover';
import { artistName, useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { next, previousTrack } from '@/services/player/controller';
import { useLook } from '@/services/player/look';
import { usePosition } from '@/services/player/position';
import { selectIsOffline, usePlayer } from '@/store/player';
import { openness, openPlayer, releasePlayer, setOpen, showPlayer, usePlayerView } from '@/store/playerView';
import { motion, radius, size } from '@/theme';

/** Round enough to belong to the capsule it lies in. */
export const MINI_COVER_RADIUS = 23;

/** A swipe this long changes the song. */
const SWIPE = 56;

function change(direction: number): void {
  void (direction > 0 ? next() : previousTrack());
}

interface Props {
  track: Track;
  width: number;
  /** The way to the full screen, in points. */
  travel: number;
}

/** The song in the dock. A pull up opens the player, a swipe to the side changes the song. */
export const MiniPlayer = memo(function MiniPlayer({ track, width, travel }: Props) {
  const t = useT();
  const isOffline = usePlayer(selectIsOffline);
  const hasNext = usePlayer((state) => state.index + 1 < state.queue.length || state.repeat === 'all');
  const slide = useSharedValue(0);

  const swipe = usePanGesture({
    activeOffsetX: [-14, 14],
    failOffsetY: [-12, 12],
    onUpdate: (event) => {
      'worklet';
      slide.set(event.translationX * 0.55);
    },
    onDeactivate: (event) => {
      'worklet';
      const way = event.translationX + event.velocityX * 0.12;
      if (Math.abs(way) > SWIPE) {
        scheduleOnRN(change, way < 0 ? 1 : -1);
        // The next name comes in from the other side.
        slide.set(way < 0 ? 40 : -40);
      }
      slide.set(withSpring(0, motion.settle));
    },
  });
  const drag = useDrag({
    value: openness,
    travel,
    direction: 'up',
    onStart: showPlayer,
    release: releasePlayer,
    onEnd: setOpen,
  });
  const gesture = useSimultaneousGestures(drag, swipe);

  // As soon as the player starts to open, its own cover takes off from this very place.
  const cover = useAnimatedStyle(() => ({ opacity: openness.get() > 0.001 ? 0 : 1 }));
  const names = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(0.7, Math.abs(slide.get()) / 90),
    transform: [{ translateX: slide.get() }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <View style={styles.row}>
        <Level length={width} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('player.open')}: ${track.title}, ${artistName(track, t)}`}
          onPress={() => openPlayer()}
          style={styles.info}
        >
          <Animated.View style={cover}>
            <TrackCover track={track} size={size.miniCover} radius={MINI_COVER_RADIUS} />
          </Animated.View>
          <Animated.View style={[styles.names, names]}>
            <Appear key={track.id}>
              <Text variant="label" numberOfLines={1}>
                {track.title}
              </Text>
              <Text variant="caption" tone="secondary" numberOfLines={1}>
                {isOffline ? t('player.offline') : artistName(track, t)}
              </Text>
            </Appear>
          </Animated.View>
        </Pressable>
        <PlayButton iconSize={28} boxSize={size.touch} />
        <IconButton
          icon={Next}
          label={t('player.nextTrack')}
          iconSize={25}
          disabled={!hasNext}
          onPress={() => void next()}
        />
      </View>
    </GestureDetector>
  );
});

/**
 * The song fills its glass from the left, or from below if the glass is small. It is minutes long,
 * so once a second is smooth enough.
 */
export function Level({ length, isUpright = false }: { length: number; isUpright?: boolean }): ReactNode {
  const isCovered = usePlayerView((state) => state.isVisible);
  const position = usePosition(!isCovered, 1000);
  const durationMs = usePlayer((state) => state.durationMs);
  const accent = useLook((state) => state.halo);
  const part = durationMs > 0 ? Math.min(1, position / durationMs) : 0;
  const way = (part - 1) * length;
  return (
    <View style={[StyleSheet.absoluteFill, styles.glass]} pointerEvents="none">
      <View
        style={[
          StyleSheet.absoluteFill,
          styles.level,
          { backgroundColor: accent, transform: [isUpright ? { translateY: -way } : { translateX: way }] },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { height: size.mini, flexDirection: 'row', alignItems: 'center', paddingRight: 9 },
  glass: { overflow: 'hidden', borderRadius: radius.dock },
  level: { opacity: 0.3 },
  info: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: size.miniInset,
  },
  names: { flex: 1 },
});
