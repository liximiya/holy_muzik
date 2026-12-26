import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import type { Track } from '@/providers/types';
import { depth, openness, releasePlayer, setOpen, usePlayerView } from '@/store/playerView';

import { Arriving } from './Arriving';
import { Header } from './Header';
import { PANEL, type PlayerLayout } from './layout';
import { LyricPanel } from './LyricPanel';
import { PageBehind } from './PageBehind';
import { SeekBar } from './SeekBar';
import { TrackTitle } from './TrackTitle';
import { Transport } from './Transport';
import { useDrag } from './useDrag';

interface Props {
  track: Track;
  isActive: boolean;
  layout: PlayerLayout;
}

export function PortraitPlayer({ track, isActive, layout }: Props) {
  const { insets, full, dock, bottom } = layout;
  const page = usePlayerView((state) => state.page);
  const behind = usePlayerView((state) => state.behind);
  const isMain = page === 'cover';
  const drag = useDrag({
    value: openness,
    travel: dock.top,
    direction: 'down',
    release: releasePlayer,
    onEnd: setOpen,
  });

  // The words push all of this up and away.
  const main = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, depth.get() * 2.4),
    transform: [{ translateY: -depth.get() * 90 }],
  }));

  return (
    <View style={styles.fill}>
      {behind && <PageBehind track={track} page={behind} isActive={isActive && !isMain} layout={layout} />}
      <View
        pointerEvents={isMain ? 'box-none' : 'none'}
        importantForAccessibility={isMain ? 'auto' : 'no-hide-descendants'}
        style={[StyleSheet.absoluteFill, { paddingTop: insets.top }]}
      >
        <GestureDetector gesture={drag}>
          <Animated.View style={[styles.fill, main]}>
            <Arriving by={openness} at={0.5} from={-24}>
              <Header track={track} />
            </Arriving>
            {/* The cover itself flies above everything, see CoverDeck. */}
            <View
              style={[styles.controls, { top: full.y - insets.top + full.size, bottom: PANEL + bottom + 6 }]}
            >
              <Arriving by={openness} at={0.34}>
                <TrackTitle track={track} isActive={isActive && isMain} />
              </Arriving>
              <Arriving by={openness} at={0.43}>
                <SeekBar isActive={isActive && isMain} />
              </Arriving>
              <Arriving by={openness} at={0.52}>
                <Transport />
              </Arriving>
            </View>
          </Animated.View>
        </GestureDetector>
        <Arriving by={openness} at={0.58} from={70} style={[styles.panel, { bottom }]}>
          <LyricPanel track={track} isActive={isActive && isMain} layout={layout} />
        </Arriving>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  controls: {
    position: 'absolute',
    left: 0,
    right: 0,
    justifyContent: 'space-evenly',
    paddingHorizontal: 24,
  },
  panel: { position: 'absolute', left: 0, right: 0 },
});
