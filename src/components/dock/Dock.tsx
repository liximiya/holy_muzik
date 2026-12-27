import { useSegments } from 'expo-router';
import { ZoneView } from 'holy-player';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { useDock } from '@/hooks/useDock';
import { useChoice } from '@/store/choice';
import { useCurrentTrack } from '@/store/player';
import { openness, usePlayerView } from '@/store/playerView';
import { motion, size } from '@/theme';

import { Drop } from './Drop';
import { MiniPlayer } from './MiniPlayer';
import { RailSong } from './RailSong';
import { RAIL_CORNER, Tabs } from './Tabs';

/** So far out of the screen both drops go when a page needs all of it, or something else their place. */
const LEAVING = 90;
/** There the user finishes something or gives it up, and nothing may lead elsewhere. */
const ALONE = ['cover', 'likes', 'whole', 'taste'];

export function useIsAlone(): boolean {
  const segments: readonly string[] = useSegments();
  return ALONE.includes(segments[0] ?? '');
}

/** Two drops of glass at the edge of the screen: the song and the tabs. */
export function Dock() {
  const { bottom, tabs, mini, isRail } = useDock();
  const track = useCurrentTrack();
  const isCovered = usePlayerView((state) => state.isVisible);
  const isAlone = useIsAlone();
  const isAway = useChoice((state) => state.list !== null) || isAlone;

  // The first song makes its glass rise from behind the tabs.
  const rise = useSharedValue(track ? 1 : 0);
  const hasSong = track !== undefined;
  useEffect(() => {
    rise.set(withSpring(hasSong ? 1 : 0, motion.open));
  }, [hasSong, rise]);
  const away = useSharedValue(isAway ? 1 : 0);
  useEffect(() => {
    away.set(withTiming(isAway ? 1 : 0, { duration: 280, easing: motion.easeOut }));
  }, [away, isAway]);

  const song = useAnimatedStyle(() => {
    const open = openness.get();
    return {
      // The player grows out of this very glass and takes its place.
      opacity: Math.min(1, rise.get() * 1.6) * (open > 0.16 ? 0 : 1 - open * 6) * (1 - away.get()),
      transform: [
        { translateX: isRail ? -away.get() * LEAVING : 0 },
        { translateY: (1 - rise.get()) * (size.mini + size.dockGap) + (isRail ? 0 : away.get() * LEAVING) },
      ],
    };
  });
  // The tabs give way to the player and come back when it closes.
  const below = useAnimatedStyle(() => {
    const open = Math.min(1, openness.get() * 2.2);
    const way = open * 70 + away.get() * LEAVING;
    return {
      opacity: (1 - open) * (1 - away.get()),
      transform: [isRail ? { translateX: -way } : { translateY: way }, { scale: 1 - 0.06 * open }],
    };
  });
  const depth = useAnimatedStyle(() => ({ opacity: 1 - away.get() }));

  return (
    <View
      pointerEvents={isCovered || isAway ? 'none' : 'box-none'}
      importantForAccessibility={isCovered || isAway ? 'no-hide-descendants' : 'auto'}
      style={StyleSheet.absoluteFill}
    >
      {/* What goes on under the glass sinks into the dark, so the buttons of the phone stay readable. */}
      {!isRail && (
        <Animated.View
          pointerEvents="none"
          style={[styles.depth, { height: bottom + size.tabs + size.mini }, depth]}
        />
      )}
      <ZoneView isAside isShut={isCovered || isAway} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <Animated.View style={[styles.piece, tabs, below]}>
          <Drop corner={isRail ? RAIL_CORNER : undefined}>
            <Tabs width={tabs.width} height={tabs.height} isUpright={isRail} />
          </Drop>
        </Animated.View>
        {track && (
          <Animated.View style={[styles.piece, mini, song]}>
            <Drop>
              {isRail ? (
                <RailSong track={track} travel={mini.top} />
              ) : (
                <MiniPlayer track={track} width={mini.width} travel={mini.top} />
              )}
            </Drop>
          </Animated.View>
        )}
      </ZoneView>
    </View>
  );
}

const styles = StyleSheet.create({
  piece: { position: 'absolute' },
  depth: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundImage:
      'linear-gradient(0deg, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.46) 38%, rgba(0,0,0,0.16) 74%, rgba(0,0,0,0) 100%)',
  },
});
