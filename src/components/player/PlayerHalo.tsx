import { StyleSheet } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle } from 'react-native-reanimated';

import { Halo } from '@/components/ui/Halo';
import { isStrongPhone } from '@/lib/device';
import { useLook } from '@/services/player/look';
import { usePlayer } from '@/store/player';
import { depth, openness, usePlayerView } from '@/store/playerView';

import { ringOver, type PlayerLayout } from './layout';

/**
 * The light over the cover. It hangs in its place while the covers change under it, takes the
 * colour of each and burns to the music. A small one waits above the corner of the lyrics.
 */
export function PlayerHalo({ layout }: { layout: PlayerLayout }) {
  const { full, thumb, isLandscape } = layout;
  const halo = useLook((state) => state.halo);
  const isPlaying = usePlayer((state) => state.wantsToPlay);
  const isOpen = usePlayerView((state) => state.isOpen);
  const isVisible = usePlayerView((state) => state.isVisible);
  const isOnCover = usePlayerView((state) => state.page === 'cover') || isLandscape;
  const big = ringOver(full);
  const small = ringOver(thumb);

  const overCover = useAnimatedStyle(() => {
    const deep = isLandscape ? 0 : depth.get();
    return {
      opacity:
        interpolate(openness.get(), [0.72, 1], [0, 1], Extrapolation.CLAMP) *
        interpolate(deep, [0, 0.3], [1, 0], Extrapolation.CLAMP),
      transform: [{ translateY: (1 - openness.get()) * 60 - deep * 40 }],
    };
  });
  const overThumb = useAnimatedStyle(() => ({
    opacity:
      interpolate(openness.get(), [0.9, 1], [0, 1], Extrapolation.CLAMP) *
      interpolate(depth.get(), [0.75, 1], [0, 1], Extrapolation.CLAMP),
  }));

  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.place, { left: big.left, top: big.top }, overCover]}>
        <Halo
          width={big.width}
          height={big.height}
          reach={big.width * 0.34}
          fall={full.size * 0.5}
          tint={halo}
          // It flares up when the player has opened, and goes dark on pause.
          isLit={isOpen && isPlaying}
          isActive={isVisible && isOnCover}
          listens
        />
      </Animated.View>
      {!isLandscape && (
        <Animated.View
          pointerEvents="none"
          style={[styles.place, { left: small.left, top: small.top }, overThumb]}
        >
          <Halo
            width={small.width}
            height={small.height}
            thickness={1.6}
            reach={small.width * 0.42}
            fall={thumb.size * 0.5}
            tint={halo}
            isLit={isPlaying}
            isActive={isVisible && !isOnCover}
            // Nobody looks at it while reading, and a weak phone has the words to move.
            isStill={!isStrongPhone}
            listens
          />
        </Animated.View>
      )}
    </>
  );
}

const styles = StyleSheet.create({ place: { position: 'absolute' } });
