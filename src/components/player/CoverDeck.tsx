import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { MINI_COVER_RADIUS } from '@/components/dock/MiniPlayer';
import { Appear } from '@/components/ui/Appear';
import { TrackCover } from '@/components/ui/TrackCover';
import { device } from '@/lib/device';
import type { Track } from '@/providers/types';
import { skipTo } from '@/services/player/controller';
import { usePlayer } from '@/store/player';
import { depth, openness, releasePlayer, setOpen, setPlayerPage, usePlayerView } from '@/store/playerView';
import { motion, radius, size } from '@/theme';

import type { PlayerLayout } from './layout';
import { useDrag } from './useDrag';

/**
 * Android 7 does not make the round corners smaller together with what they are cut from. There the
 * picture itself has them, and does not turn into a disc on its way to the dock.
 */
const canCut = device.sdk >= 26;

/** Part of the way to the next cover after which it wins. */
const ENOUGH = 0.22;

function mix(part: number, from: number, to: number): number {
  'worklet';
  return from + (to - from) * part;
}

/**
 * The covers of the queue stand side by side under the light, and the finger pulls the next
 * one in. The whole deck flies: from the dock to the middle of the screen and on to the corner.
 */
export function CoverDeck({ layout }: { layout: PlayerLayout }) {
  const { mini, full, thumb, width, dock, isLandscape } = layout;
  const queue = usePlayer((state) => state.queue);
  const index = usePlayer((state) => state.index);
  const isPlaying = usePlayer((state) => state.wantsToPlay);
  const isOnCover = usePlayerView((state) => state.isVisible && state.page === 'cover');
  const trackId = queue[index]?.id;
  const step = isLandscape ? full.size + 32 : (width + full.size) / 2 + 16;

  /** The number of the cover in the middle, with a fraction while the deck is moving. */
  const at = useSharedValue(index);
  const heading = useSharedValue(index);
  const held = useSharedValue(index);

  const shownId = useRef(trackId);
  useEffect(() => {
    const isSameSong = shownId.current === trackId;
    shownId.current = trackId;
    if (heading.get() === index) return;
    heading.set(index);
    // One step away the covers slide; after a jump, or if only the order changed, nothing moves.
    const isNear = Math.abs(index - at.get()) < 1.6;
    at.set(!isSameSong && isNear ? withSpring(index, motion.sheet) : index);
  }, [at, heading, index, trackId]);

  const rest = useSharedValue(isPlaying ? 0 : 1);
  useEffect(() => {
    rest.set(withSpring(isPlaying ? 0 : 1, motion.lively));
  }, [isPlaying, rest]);

  const last = queue.length - 1;
  const swipe = usePanGesture({
    enabled: isOnCover,
    activeOffsetX: [-12, 12],
    failOffsetY: [-14, 14],
    onActivate: () => {
      'worklet';
      held.set(at.get());
      at.set(at.get());
    },
    onUpdate: (event) => {
      'worklet';
      const next = held.get() - event.translationX / step;
      // Beyond the first and the last song the deck resists.
      at.set(next < 0 ? next * 0.3 : next > last ? last + (next - last) * 0.3 : next);
    },
    onDeactivate: (event) => {
      'worklet';
      const from = heading.get();
      const way = held.get() - event.translationX / step - event.velocityX * 0.0006 - from;
      const target = Math.min(last, Math.max(0, way > ENOUGH ? from + 1 : way < -ENOUGH ? from - 1 : from));
      at.set(withSpring(target, { ...motion.sheet, velocity: -event.velocityX / step }));
      if (target === from) return;
      heading.set(target);
      scheduleOnRN(skipTo, target);
    },
  });
  const drag = useDrag({
    value: openness,
    travel: dock.top,
    direction: 'down',
    isEnabled: isOnCover,
    release: releasePlayer,
    onEnd: setOpen,
  });
  const tap = useTapGesture({
    enabled: isOnCover && !isLandscape,
    // Without this the end of a swipe counts as a tap too.
    maxDistance: 10,
    maxDuration: 350,
    onDeactivate: (event) => {
      'worklet';
      if (!event.canceled) scheduleOnRN(setPlayerPage, 'lyrics');
    },
  });
  const gesture = useSimultaneousGestures(swipe, drag, tap);

  const deck = useAnimatedStyle(() => {
    const open = openness.get();
    const deep = isLandscape ? 0 : depth.get();
    const side = mix(open, mini.size, mix(deep, full.size, thumb.size));
    const x = mix(open, mini.x, mix(deep, full.x, thumb.x));
    const y = mix(open, mini.y, mix(deep, full.y, thumb.y));
    return {
      // In the dock the mini-player shows a cover of its own.
      opacity: open > 0.001 ? 1 : 0,
      transform: [
        { translateX: x + (side - full.size) / 2 },
        { translateY: y + (side - full.size) / 2 },
        { scale: (side / full.size) * (1 - 0.06 * rest.get() * open * (1 - deep)) },
      ],
    };
  });

  const numbers = [index - 1, index, index + 1].filter((number) => queue[number] !== undefined);
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        pointerEvents={isOnCover ? 'auto' : 'none'}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={[styles.deck, { width: full.size, height: full.size }, deck]}
      >
        {numbers.map((number) => {
          const track = queue[number];
          return (
            track && (
              <DeckCover
                key={`${number}#${track.id}`}
                track={track}
                number={number}
                at={at}
                step={step}
                layout={layout}
                isCurrent={number === index}
              />
            )
          );
        })}
      </Animated.View>
    </GestureDetector>
  );
}

interface DeckCoverProps {
  track: Track;
  number: number;
  at: SharedValue<number>;
  step: number;
  layout: PlayerLayout;
  isCurrent: boolean;
}

function DeckCover({ track, number, at, step, layout, isCurrent }: DeckCoverProps) {
  const { mini, full, thumb, isLandscape } = layout;
  const place = useAnimatedStyle(() => {
    const distance = number - at.get();
    const far = Math.min(1, Math.abs(distance));
    const isInFlight = openness.get() < 0.995 || (!isLandscape && depth.get() > 0.001);
    return {
      opacity: isInFlight && !isCurrent ? 0 : 1 - (isLandscape ? 1 : 0.45) * far,
      transform: [{ translateX: distance * step }, { scale: 1 - 0.1 * far }],
    };
  });
  // A disc in the dock, a card with round corners here. The deck is scaled, and its corners with it.
  const corners = useAnimatedStyle(() => {
    if (!isCurrent) return { borderRadius: radius.card };
    const open = openness.get();
    const deep = isLandscape ? 0 : depth.get();
    const side = mix(open, mini.size, mix(deep, full.size, thumb.size));
    const seen = mix(Math.min(1, open), MINI_COVER_RADIUS, mix(deep, radius.card, radius.cover));
    return { borderRadius: (seen * full.size) / side };
  });
  const shadow = useAnimatedStyle(() => ({
    opacity: Math.max(0, openness.get() * 2.5 - 1.5) * (1 - Math.min(1, depth.get() * 3)),
  }));

  return (
    <Appear style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, place]}>
        <Animated.View style={[StyleSheet.absoluteFill, shadow]}>
          <View style={[StyleSheet.absoluteFill, styles.shadow]} />
        </Animated.View>
        <Animated.View style={[{ width: full.size, height: full.size }, canCut && [styles.frame, corners]]}>
          <TrackCover
            track={track}
            size={full.size}
            previewSize={size.miniCover}
            radius={canCut ? 0 : radius.card}
          />
        </Animated.View>
      </Animated.View>
    </Appear>
  );
}

const styles = StyleSheet.create({
  deck: { position: 'absolute', left: 0, top: 0 },
  frame: { overflow: 'hidden' },
  shadow: { borderRadius: radius.card, boxShadow: '0 26 54 -6 rgba(0,0,0,0.46)' },
});
