import { RevealView } from 'holy-player';
import { startTransition, useEffect, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle } from 'react-native-reanimated';

import { Aura } from '@/components/ui/Aura';
import type { Track } from '@/providers/types';
import { device } from '@/lib/device';
import { whenFree } from '@/lib/whenFree';
import { useLook } from '@/services/player/look';
import { useCurrentTrack, usePlayer } from '@/store/player';
import { closePlayer, openness, setPlayerPage, settlePage, usePlayerView } from '@/store/playerView';
import { color, radius } from '@/theme';

import { CoverDeck } from './CoverDeck';
import { LandscapePlayer } from './LandscapePlayer';
import { usePlayerLayout } from './layout';
import { PlayerHalo } from './PlayerHalo';
import { PortraitPlayer } from './PortraitPlayer';

/** The full player is built when the song has appeared in the dock and the phone is free again. */
const BUILD_AFTER_MS = 900;

/** `RevealView` is fully open when its first child has gone this far. */
const WAY = 1000;

/** The full player. The glass of the dock itself grows into it, above all screens. */
export function PlayerOverlay() {
  const track = useCurrentTrack();
  return track ? <Player track={track} /> : null;
}

function Player({ track }: { track: Track }) {
  const layout = usePlayerLayout();
  const { dock, height, isLandscape } = layout;
  const mesh = useLook((state) => state.mesh);
  const isVisible = usePlayerView((state) => state.isVisible);
  const isDeep = usePlayerView((state) => state.page !== 'cover') && !isLandscape;
  // Whoever follows the words does not touch the screen, and a television would show its pictures.
  const isPlaying = usePlayer((state) => state.isPlaying);
  const hasWords = usePlayerView((state) => state.page === 'lyrics') || device.isTv;

  const [isBuilt, setBuilt] = useState(isVisible);
  if (isVisible && !isBuilt) setBuilt(true);
  useEffect(() => {
    const build = () => startTransition(() => setBuilt(true));
    const timer = setTimeout(() => whenFree(build), BUILD_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!isLandscape) settlePage();
  }, [isLandscape]);

  useEffect(() => {
    if (!isVisible) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isDeep) setPlayerPage('cover');
      else closePlayer();
      return true;
    });
    return () => subscription.remove();
  }, [isVisible, isDeep]);

  const lead = useAnimatedStyle(() => ({ transform: [{ translateX: openness.get() * WAY }] }));
  // The clear glass of the dock turns into colour while the window is still small.
  const inside = useAnimatedStyle(() => ({
    opacity: interpolate(openness.get(), [0, 0.14], [0, 1], Extrapolation.CLAMP),
  }));

  if (!isBuilt) return null;
  return (
    // While it is closed, a finger goes through it to the dock and the pages.
    <View style={StyleSheet.absoluteFill} pointerEvents={isVisible ? 'auto' : 'none'}>
      <RevealView
        isShut={!isVisible}
        isAwake={isVisible && isPlaying && hasWords}
        importantForAccessibility={isVisible ? 'auto' : 'no-hide-descendants'}
        accessibilityViewIsModal={isVisible}
        fromX={dock.left}
        fromY={dock.top}
        fromWidth={dock.width}
        fromHeight={dock.height}
        fromRadius={radius.dock}
        toRadius={radius.sheet}
        style={StyleSheet.absoluteFill}
      >
        <Animated.View collapsable={false} pointerEvents="none" style={[styles.lead, lead]} />
        <Animated.View style={[styles.fill, styles.dark, inside]}>
          <Aura
            mesh={mesh}
            veil={0.55}
            isActive={isVisible}
            listens
            originX={0.5}
            originY={(layout.full.y + layout.full.size / 2) / height}
          />
          {isLandscape ? (
            <LandscapePlayer track={track} isActive={isVisible} layout={layout} />
          ) : (
            <PortraitPlayer track={track} isActive={isVisible} layout={layout} />
          )}
        </Animated.View>
      </RevealView>
      <CoverDeck layout={layout} />
      <PlayerHalo layout={layout} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  lead: { position: 'absolute', width: 1, height: 1 },
  dark: { backgroundColor: color.background },
});
