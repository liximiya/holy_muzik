import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeInDown, FadeOutUp, useAnimatedStyle } from 'react-native-reanimated';

import { Glass } from '@/components/ui/Glass';
import { IconButton } from '@/components/ui/IconButton';
import { Lyrics, Queue } from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import { useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { useLyrics } from '@/services/lyrics';
import type { LyricLine } from '@/services/lyrics/lrc';
import { usePlayer } from '@/store/player';
import {
  depth,
  releasePage,
  setDeep,
  setPlayerPage,
  showLyrics,
  sungAt,
  usePlayerView,
} from '@/store/playerView';
import { GUTTER, motion, radius, size, typography } from '@/theme';

import { LINE_AT, PANEL, type PlayerLayout } from './layout';
import { WORDS_SIZE } from './LyricsView';
import { useActiveLine } from './useActiveLine';
import { useDrag } from './useDrag';

const NO_LINES: LyricLine[] = [];
const ICON = 24;
const INSET = 20;
const GAP = 14;

/** Where the words in the glass begin, from the left edge of the screen. */
export const PANEL_TEXT_X = size.dockSide + INSET + ICON + GAP;
export const PANEL_TEXT_SIZE = typography.label.fontSize;

/** Glass with the line being sung. Pulled up, the line grows into the whole text. */
export function LyricPanel({
  track,
  isActive,
  layout,
}: {
  track: Track;
  isActive: boolean;
  layout: PlayerLayout;
}) {
  const t = useT();
  const { height, bottom, words: place } = layout;
  const { lyrics } = useLyrics(track);
  const lines = lyrics?.lines ?? NO_LINES;
  const active = useActiveLine(lines, isActive);
  const upNext = usePlayer((state) => state.queue[state.index + 1]);
  const isQueue = usePlayerView((state) => state.behind === 'queue');

  const line = lines[active]?.text;
  const text =
    line ??
    (lines.length > 0 || lyrics?.plain
      ? t('player.lyrics')
      : upNext
        ? `${t('player.next')}: ${upNext.title}`
        : t('player.lyrics'));

  // The way of the line from the glass to its place among the others.
  const start = height - bottom - PANEL / 2;
  const expected = place.top + (height - place.top - place.bottom) * LINE_AT + 28;
  const drag = useDrag({
    value: depth,
    travel: start - expected,
    direction: 'up',
    onStart: showLyrics,
    release: releasePage,
    onEnd: setDeep,
  });
  const glass = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, depth.get() * 3),
    transform: [{ translateY: depth.get() * ((sungAt.get() || expected) - start) }],
  }));
  const flying = useAnimatedStyle(() => {
    const part = depth.get();
    // The page with the words takes the line over as soon as it is ready.
    const isTaken = sungAt.get() > 0 || isQueue;
    return {
      opacity: 1 - Math.min(1, part * (isTaken ? 8 : 1.6)),
      transform: [
        { translateY: part * ((sungAt.get() || expected) - start) },
        { translateX: part * (GUTTER - PANEL_TEXT_X) },
        { scale: 1 + part * (WORDS_SIZE / PANEL_TEXT_SIZE - 1) },
      ],
    };
  });

  return (
    <GestureDetector gesture={drag}>
      <View style={styles.panel}>
        <Animated.View style={[StyleSheet.absoluteFill, glass]}>
          <Glass radius={radius.dock} milk={0.17} />
          <View style={styles.icon}>
            <Lyrics size={ICON} />
          </View>
          <IconButton
            icon={Queue}
            label={t('player.queue')}
            iconSize={25}
            onPress={() => setPlayerPage('queue')}
            style={styles.queue}
          />
        </Animated.View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('player.lyrics')}
          onPress={() => setPlayerPage('lyrics')}
          style={styles.words}
        >
          <Animated.View style={[styles.window, flying]}>
            {/* The next line waits until the last one is almost gone: two at once cannot be read. */}
            <Animated.View
              key={`${track.id}${active}`}
              entering={FadeInDown.delay(80).duration(280).easing(motion.easeOut)}
              exiting={FadeOutUp.duration(110)}
              style={styles.line}
            >
              <Text variant="label" numberOfLines={2} style={styles.text}>
                {line === '' ? '♪' : text}
              </Text>
            </Animated.View>
          </Animated.View>
        </Pressable>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  panel: { height: PANEL, marginHorizontal: size.dockSide },
  icon: { position: 'absolute', left: INSET, top: (PANEL - ICON) / 2 },
  queue: { position: 'absolute', right: 9, top: (PANEL - size.touch) / 2 },
  words: {
    position: 'absolute',
    left: 0,
    right: size.touch + 12,
    top: 0,
    bottom: 0,
    paddingLeft: INSET + ICON + GAP,
  },
  window: { flex: 1, justifyContent: 'center', transformOrigin: 'left center' },
  line: { position: 'absolute', left: 0, right: 0 },
  text: { lineHeight: 19 },
});
