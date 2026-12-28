import * as Haptics from 'expo-haptics';
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  css,
  cubicBezier,
  FadeOut,
  type FrameCallback,
  scrollTo,
  type SharedValue,
  useAnimatedRef,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useScrollOffset,
  useSharedValue,
} from 'react-native-reanimated';

import { Appear } from '@/components/ui/Appear';
import { Button } from '@/components/ui/Button';
import { Empty } from '@/components/ui/Empty';
import { Failure } from '@/components/ui/Failure';
import { Lyrics, Note } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import { useFromUI } from '@/hooks/useFromUI';
import { useRealBlur } from '@/hooks/useGlass';
import { useT } from '@/i18n';
import { device, isStrongPhone } from '@/lib/device';
import { useLyrics } from '@/services/lyrics';
import type { LyricLine } from '@/services/lyrics/lrc';
import { seekTo } from '@/services/player/controller';
import { useCurrentTrack } from '@/store/player';
import { sungAt } from '@/store/playerView';
import { color, motion, semibold, typography } from '@/theme';

import { Arriving } from './Arriving';
import { LINE_AT, WORDS_FROM } from './layout';
import { useActiveLine } from './useActiveLine';

/** After the user scrolls by hand the text stays where they left it for this long. */
const HANDS_OFF_MS = 4000;

/** Text is cut at the edges of its view, so the view is wider than the words by the size of the glow. */
const GLOW = 24;

/** Lines fade out at the top and at the bottom, except the very first one. */
const FADE = 56;

/** Lines that move on their own: this many above the one being sung and below it. */
const ABOVE = 3;
const BELOW = 10;
/** Seconds by which every next line is late. */
const LAG = 0.042;

interface Wave {
  /** Number of the line that belongs to `offsets[0]`. */
  first: number;
  offsets: number[];
}

/** How the page opens: the line being sung comes from somewhere else and the others grow out of it. */
interface Flight {
  /** 0…1 */
  by: SharedValue<number>;
  /** Where that line is before, seen from this page: its left edge and its middle. */
  x: number;
  y: number;
  /** And the size of its letters. */
  scale: number;
  /** The upper edge of this page on the screen. */
  top: number;
}

interface LinkProps {
  index: number;
  wave: SharedValue<Wave>;
  /** Number of the line being sung. */
  leader: SharedValue<number>;
  by?: SharedValue<number>;
  children: ReactNode;
}

/** How close to the line being sung the others are before they spread, in points per line. */
const FOLDED = 34;

/** Holds a line back for a moment, so that the text moves up like a chain, link after link. */
function Link({ index, wave, leader, by, children }: LinkProps) {
  const style = useAnimatedStyle(() => {
    const { first, offsets } = wave.get();
    const late = offsets[index - first] ?? 0;
    const open = by ? by.get() : 1;
    const way = index - leader.get();
    if (open >= 1 || way === 0) return { opacity: 1, transform: [{ translateY: late }] };
    // The nearest lines come first.
    const part = Math.min(1, Math.max(0, (open - 0.14 - Math.min(0.36, Math.abs(way) * 0.06)) / 0.5));
    return { opacity: part, transform: [{ translateY: late - (1 - part) * way * FOLDED }] };
  });
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** How far a line is from the one being sung: 0 is the line itself, -1 is already sung. */
type Distance = -1 | 0 | 1 | 2 | 3;

interface LineProps {
  line: LyricLine;
  index: number;
  distance: Distance;
  isBlurred: boolean;
  fontSize: number;
  onLayoutLine: (index: number, y: number, height: number) => void;
  onPressLine: (line: LyricLine) => void;
  wave: SharedValue<Wave>;
  leader: SharedValue<number>;
  by?: SharedValue<number>;
}

const Line = memo(function Line({
  line,
  index,
  distance,
  isBlurred,
  fontSize,
  onLayoutLine,
  onPressLine,
  wave,
  leader,
  by,
}: LineProps) {
  const isActive = distance === 0;
  const words = (
    <Animated.Text
      maxFontSizeMultiplier={1.2}
      style={[
        lineStyles.line,
        { fontSize, lineHeight: fontSize * 1.24 },
        tones[distance],
        isBlurred && blurs[distance],
      ]}
    >
      {line.text || '♪'}
    </Animated.Text>
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: isActive }}
      focusable={!device.isTv}
      onPress={() => onPressLine(line)}
      onLayout={({ nativeEvent: { layout } }) => onLayoutLine(index, layout.y, layout.height)}
    >
      {isStrongPhone ? (
        <Link index={index} wave={wave} leader={leader} by={by}>
          {words}
        </Link>
      ) : (
        words
      )}
    </Pressable>
  );
});

/** Letters on a phone held upright. */
export const WORDS_SIZE = 29;

interface Props {
  isActive: boolean;
  fontSize?: number;
  flight?: Flight;
}

export function LyricsView({ isActive, fontSize = WORDS_SIZE, flight }: Props) {
  const t = useT();
  const track = useCurrentTrack();
  const { lyrics, isLoading, error, retry } = useLyrics(track);

  if (isLoading) {
    return (
      <View style={styles.center}>
        <Spinner size={34} />
      </View>
    );
  }
  if (error) return <Failure error={error} onRetry={() => void retry()} />;
  if (lyrics && lyrics.lines.length > 0) {
    // New song, new list: positions of the old lines must not be used.
    return (
      <SyncedLyrics
        key={track?.id}
        lines={lyrics.lines}
        isActive={isActive}
        fontSize={fontSize}
        flight={flight}
      />
    );
  }
  if (lyrics?.plain) {
    const page = (
      <Animated.ScrollView
        contentContainerStyle={styles.plainPage}
        fadingEdgeLength={FADE}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.plain}>{lyrics.plain}</Text>
      </Animated.ScrollView>
    );
    return flight ? (
      <Arriving by={flight.by} at={0.3} from={160} style={styles.fill}>
        {page}
      </Arriving>
    ) : (
      page
    );
  }
  return lyrics?.isInstrumental ? (
    <Empty icon={Note} title={t('player.instrumental')} />
  ) : (
    <Empty icon={Lyrics} title={t('player.noLyrics')} />
  );
}

function SyncedLyrics({
  lines,
  isActive,
  fontSize,
  flight,
}: Props & { fontSize: number; lines: LyricLine[] }) {
  const t = useT();
  const isBlurred = useRealBlur();
  const isStill = useReducedMotion();
  const active = useActiveLine(lines, isActive);
  const count = lines.length;

  const scroll = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(scroll);
  const places = useRef<{ y: number; height: number }[]>([]);
  const isPlaced = useRef(false);
  const [viewHeight, setViewHeight] = useState(0);
  const [isFollowing, setFollowing] = useState(true);
  const handsOff = useRef<ReturnType<typeof setTimeout>>(undefined);

  // The line being sung goes to its place on a spring, and each next one follows the one above
  // it. Every line remembers where it is, so a fast song never makes the text jump.
  const goal = useSharedValue(0);
  const speed = useSharedValue(0);
  const leader = useSharedValue(0);
  const wave = useSharedValue<Wave>({ first: 0, offsets: [] });
  /** The middle of the line being sung, from the top of the page; 0 while nothing is in its place. */
  const middle = useSharedValue(0);
  /** Scroll positions of the links of the chain, by the number of the line. */
  const links = useSharedValue<Record<number, number>>({});

  const frames = useRef<FrameCallback>(null);
  const stop = useFromUI(() => frames.current?.setActive(false));
  const chain = useFrameCallback(({ timeSincePreviousFrame }) => {
    'worklet';
    const seconds = Math.min(0.032, (timeSincePreviousFrame ?? 16) / 1000);
    const old = links.get();
    const front = leader.get();
    const now = offset.get();
    const from = old[front] ?? now;
    const pull = 92 * (goal.get() - from) - 15.5 * speed.get();
    const velocity = speed.get() + pull * seconds;
    const head = from + velocity * seconds;
    speed.set(velocity);

    const next: Record<number, number> = { [front]: head };
    const offsets: number[] = [];
    let isCalm = Math.abs(goal.get() - head) < 0.4 && Math.abs(velocity) < 6;
    let above = head;
    for (let i = front - 1; i >= front - ABOVE; i--) {
      const at = old[i] ?? now;
      next[i] = at + (head - at) * (1 - Math.exp(-seconds / 0.05));
      offsets.unshift(head - next[i]!);
    }
    offsets.push(0);
    for (let i = front + 1; i <= front + BELOW; i++) {
      const at = old[i] ?? now;
      above = at + (above - at) * (1 - Math.exp(-seconds / LAG));
      next[i] = above;
      offsets.push(head - above);
      if (Math.abs(head - above) > 0.4) isCalm = false;
    }
    if (isCalm) {
      links.set({});
      speed.set(0);
      wave.set({ first: front - ABOVE, offsets: [] });
      scrollTo(scroll, 0, goal.get(), false);
      stop();
      return;
    }
    links.set(next);
    wave.set({ first: front - ABOVE, offsets });
    scrollTo(scroll, 0, head, false);
  }, false);
  useEffect(() => {
    frames.current = chain;
  }, [chain]);

  const follow = useCallback(
    (index: number) => {
      const place = places.current[Math.max(0, index)];
      if (!place || viewHeight === 0) return;
      // At the end of the song the text stands still, and the light goes on down the lines.
      const last = places.current[count - 1];
      const end = last ? last.y + last.height + FADE - viewHeight : Infinity;
      const y = Math.max(0, Math.min(end, place.y - viewHeight * LINE_AT));
      middle.set(place.y - y + place.height / 2);
      if (flight) sungAt.set(flight.top + place.y - y + place.height / 2);
      if (isStill || !isPlaced.current) {
        leader.set(Math.max(0, index));
        isPlaced.current = true;
        scroll.current?.scrollTo({ y, animated: false });
        return;
      }
      goal.set(y);
      leader.set(Math.max(0, index));
      chain.setActive(true);
    },
    [chain, flight, goal, isStill, leader, middle, scroll, count, viewHeight],
  );

  useEffect(() => {
    if (isFollowing && isActive) follow(active);
  }, [active, follow, isActive, isFollowing]);

  useEffect(
    () => () => {
      clearTimeout(handsOff.current);
      sungAt.set(0);
    },
    [],
  );

  // The page opens out of the line that is being sung: it flies from its old place to the new one.
  const flying = useAnimatedStyle(() => {
    if (!flight) return {};
    const part = flight.by.get();
    const at = middle.get();
    const scale = 1 + (flight.scale / fontSize - 1) * (1 - part);
    const isReady = at > 0 ? 1 : 0;
    return {
      // A weak phone brings all the lines at once.
      opacity: isReady * Math.min(1, isStrongPhone ? part * 8 : Math.max(0, part - 0.05) * 3),
      transform: [
        { translateX: (1 - part) * flight.x },
        { translateY: at + (1 - part) * (flight.y - at) - scale * at },
        { scale },
      ],
    };
  });

  const letGo = () => {
    chain.setActive(false);
    links.set({});
    speed.set(0);
    wave.set({ first: 0, offsets: [] });
    setFollowing(false);
    clearTimeout(handsOff.current);
  };
  const returnLater = () => {
    clearTimeout(handsOff.current);
    handsOff.current = setTimeout(() => setFollowing(true), HANDS_OFF_MS);
  };

  const onLayoutLine = useCallback((index: number, y: number, height: number) => {
    places.current[index] = { y, height };
  }, []);

  const onPressLine = useCallback((line: LyricLine) => {
    void Haptics.selectionAsync();
    clearTimeout(handsOff.current);
    setFollowing(true);
    void seekTo(line.timeMs);
  }, []);

  return (
    <Animated.View
      style={[styles.fill, styles.page, flying]}
      onLayout={({ nativeEvent }) => setViewHeight(nativeEvent.layout.height)}
    >
      <Animated.ScrollView
        ref={scroll}
        // On a television the words only follow the song: the arrows of the remote are for the buttons.
        scrollEnabled={!device.isTv}
        style={styles.lines}
        fadingEdgeLength={FADE}
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={letGo}
        onScrollEndDrag={returnLater}
        onMomentumScrollEnd={isFollowing ? undefined : returnLater}
        contentContainerStyle={{
          paddingTop: FADE - 16 + viewHeight * WORDS_FROM,
          paddingBottom: FADE,
        }}
      >
        {/* Their places are counted from the room above, which is not known before the height is. */}
        {(WORDS_FROM === 0 || viewHeight > 0) &&
          lines.map((line, index) => (
            <Line
              key={index}
              line={line}
              index={index}
              distance={index < active ? -1 : (Math.min(3, index - Math.max(active, 0)) as Distance)}
              isBlurred={isBlurred && isFollowing}
              fontSize={fontSize}
              onLayoutLine={onLayoutLine}
              onPressLine={onPressLine}
              wave={wave}
              leader={leader}
              by={flight?.by}
            />
          ))}
      </Animated.ScrollView>
      {!isFollowing && (
        <Animated.View exiting={FadeOut.duration(motion.quick)} style={styles.follow}>
          <Appear duration={motion.quick}>
            <Button title={t('player.follow')} kind="primary" onPress={() => setFollowing(true)} />
          </Appear>
        </Animated.View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { transformOrigin: 'left top' },
  lines: { marginHorizontal: -GLOW },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  plainPage: { paddingTop: FADE - 16, paddingBottom: 60 },
  plain: { ...typography.title, fontWeight: semibold, lineHeight: 34 },
  follow: { position: 'absolute', alignSelf: 'center', bottom: 12 },
});

/** Lines change by CSS transitions: they run on the UI thread, and only while something changes. */
const lineStyles = css.create({
  line: {
    ...typography.display,
    color: color.text,
    paddingVertical: 10,
    paddingHorizontal: GLOW,
    transformOrigin: 'left center',
    transitionProperty: ['opacity', 'transform'],
    transitionDuration: 420,
    transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
  },
  sung: { opacity: 0.3, transform: [{ scale: 0.965 }] },
  active: {
    opacity: 1,
    transform: [{ scale: 1 }],
    textShadowColor: 'rgba(255,255,255,0.45)',
    textShadowRadius: 16,
  },
  next: { opacity: 0.52, transform: [{ scale: 0.965 }] },
  second: { opacity: 0.38, transform: [{ scale: 0.965 }] },
  far: { opacity: 0.27, transform: [{ scale: 0.965 }] },
  blur1: { filter: [{ blur: 0.8 }] },
  blur2: { filter: [{ blur: 1.5 }] },
  blur3: { filter: [{ blur: 2.4 }] },
});

const tones = {
  [-1]: lineStyles.sung,
  0: lineStyles.active,
  1: lineStyles.next,
  2: lineStyles.second,
  3: lineStyles.far,
};
const blurs = {
  [-1]: lineStyles.blur2,
  0: undefined,
  1: lineStyles.blur1,
  2: lineStyles.blur2,
  3: lineStyles.blur3,
};
