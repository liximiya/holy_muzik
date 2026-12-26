import * as Haptics from 'expo-haptics';
import { memo, useEffect, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  clamp,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { Glass } from '@/components/ui/Glass';
import { IconButton } from '@/components/ui/IconButton';
import { Close, Grip } from '@/components/ui/icons';
import { PlayingBars } from '@/components/ui/PlayingBars';
import { Text } from '@/components/ui/Text';
import { TrackCover } from '@/components/ui/TrackCover';
import { useFromUI } from '@/hooks/useFromUI';
import { artistName, useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { useLook } from '@/services/player/look';
import { color, motion, radius } from '@/theme';

const ROW = 64;
const COVER = 46;
/** The carried row is a piece of glass a little wider than the others. */
const WIDER = 8;
/** The list is cut at its edges, so it is wider than the rows by more than a carried one grows. */
const ROOM = 18;
/** Width of the strip at the right edge by which rows are taken. */
const HANDLE = 46;
/** Rows appear and disappear in portions, and that many wait on both sides of the screen. */
const PORTION = 5;
const SPARE = 7;
/** A row carried nearer than this to an edge moves the list, the faster the nearer. */
const EDGE = 64;
const FASTEST = 1100;

const GLIDE = { duration: 240, easing: motion.easeOut };

type Places = Record<string, number>;

/** The finger and the rows live on the UI thread; React hears of a new order when the row is let go. */
interface Drag {
  /** Where every row stands. Changed by the finger at once and confirmed by React a moment later. */
  places: SharedValue<Places>;
  count: SharedValue<number>;
  /** The row in the hand, the place it was taken from and the one it would fall into. */
  held: SharedValue<string | null>;
  from: SharedValue<number>;
  to: SharedValue<number>;
  /** Top of that row, counted from the top of the first one. */
  top: SharedValue<number>;
}

interface Props {
  tracks: readonly Track[];
  /** The song playing now. It is marked and cannot be removed. */
  current?: number;
  /** From this one on the songs were added by the app. */
  similarFrom?: number | null;
  /** The row to begin with. */
  startAt?: number;
  /** Room under the last row. */
  bottom: number;
  /** The colour of the carried row. Without it that of the song that plays. */
  surface?: string;
  /** What the button that removes a row is called. */
  removeLabel: string;
  header?: ReactElement;
  onPress?: (index: number) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
}

/** The same song may stand in a queue twice. */
function idsOf(tracks: readonly Track[]): string[] {
  const seen = new Map<string, number>();
  return tracks.map(({ id }) => {
    const times = seen.get(id) ?? 0;
    seen.set(id, times + 1);
    return times === 0 ? id : `${id}#${times}`;
  });
}

function placesOf(ids: readonly string[]): Places {
  return Object.fromEntries(ids.map((id, index) => [id, index]));
}

function firstOf(offset: number): number {
  'worklet';
  return Math.max(0, Math.floor(offset / ROW / PORTION) * PORTION);
}

/** Where a row stands when the one at `from` is put to `to`. */
function shifted(place: number, from: number, to: number): number {
  'worklet';
  if (place === from) return to;
  if (place > from && place <= to) return place - 1;
  if (place < from && place >= to) return place + 1;
  return place;
}

/** Songs in an order the user can change: a row is taken by its handle and the others make room for it. */
export function SortableTracks({
  tracks,
  current = -1,
  similarFrom = null,
  startAt = 0,
  bottom,
  surface,
  removeLabel,
  header,
  onPress,
  onMove,
  onRemove,
}: Props) {
  const { height } = useWindowDimensions();
  const ids = idsOf(tracks);
  const places = placesOf(ids);
  const count = tracks.length;
  const [first, setFirst] = useState(() => firstOf(startAt * ROW));
  const [held, setHeld] = useState<string | null>(null);
  /** The last row that was carried: its glass still melts away after it has been put down. */
  const [carried, setCarried] = useState<string | null>(null);

  const list = useAnimatedRef<Animated.ScrollView>();
  const offset = useSharedValue(startAt * ROW);
  const view = useSharedValue(height);
  const head = useSharedValue(0);
  /** The finger: how far it has moved, and how far the list had been scrolled when it came. */
  const moved = useSharedValue(0);
  const scrolled = useSharedValue(0);
  const drag: Drag = {
    places: useSharedValue(places),
    count: useSharedValue(count),
    held: useSharedValue<string | null>(null),
    from: useSharedValue(-1),
    to: useSharedValue(-1),
    top: useSharedValue(0),
  };

  useEffect(() => {
    drag.places.set(places);
    drag.count.set(count);
  }, [drag.places, drag.count, places, count]);

  const hold = useFromUI((id: string | null) => {
    setHeld(id);
    if (!id) return;
    setCarried(id);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  });
  const tick = useFromUI(() => void Haptics.selectionAsync());
  const drop = useFromUI(onMove);
  const showFrom = useFromUI(setFirst);

  const aim = () => {
    'worklet';
    const last = drag.count.get() - 1;
    const top = drag.from.get() * ROW + moved.get() + offset.get() - scrolled.get();
    drag.top.set(clamp(top, -ROW / 3, last * ROW + ROW / 3));
    const to = clamp(Math.round(top / ROW), 0, last);
    if (to === drag.to.get()) return;
    drag.to.set(to);
    tick();
  };

  const pan = usePanGesture({
    minDistance: 2,
    hitSlop: { right: 0, width: HANDLE },
    onActivate: (event) => {
      'worklet';
      const row = Math.floor((event.y - event.translationY) / ROW);
      const known = drag.places.get();
      const id = Object.keys(known).find((key) => known[key] === row);
      if (id === undefined) return;
      moved.set(event.translationY);
      scrolled.set(offset.get());
      drag.from.set(row);
      drag.to.set(row);
      drag.held.set(id);
      aim();
      hold(id);
    },
    onUpdate: (event) => {
      'worklet';
      if (drag.held.get() === null) return;
      moved.set(event.translationY);
      aim();
    },
    onFinalize: (event) => {
      'worklet';
      if (drag.held.get() === null) return;
      const from = drag.from.get();
      const to = event.canceled ? from : drag.to.get();
      if (from !== to) {
        const known = drag.places.get();
        const next: Places = {};
        for (const id of Object.keys(known)) next[id] = shifted(known[id] ?? 0, from, to);
        drag.places.set(next);
        drop(from, to);
      }
      drag.held.set(null);
      hold(null);
    },
  });

  const onScroll = useAnimatedScrollHandler((event) => {
    offset.set(event.contentOffset.y);
    if (drag.held.get() !== null) aim();
  });
  useAnimatedReaction(
    () => firstOf(offset.get() - head.get()),
    (now, before) => {
      if (before !== null && now !== before) showFrom(now);
    },
  );

  // While a row is held at an edge the list moves by itself, even if the finger does not.
  const clock = useFrameCallback(({ timeSincePreviousFrame }) => {
    if (drag.held.get() === null) return;
    const top = head.get() + drag.top.get() - offset.get();
    const above = EDGE - top;
    const below = top + ROW - (view.get() - Math.min(bottom, view.get() / 3) - EDGE);
    const pull = above > 0 ? -above : below > 0 ? below : 0;
    if (pull === 0) return;
    const step = clamp(pull / EDGE, -1, 1) * FASTEST * ((timeSincePreviousFrame ?? 16) / 1000);
    const end = Math.max(0, head.get() + drag.count.get() * ROW + bottom - view.get());
    const next = clamp(offset.get() + step, 0, end);
    if (Math.abs(next - offset.get()) > 0.5) scrollTo(list, 0, next, false);
  }, false);
  useEffect(() => clock.setActive(held !== null), [clock, held]);

  const last = Math.min(count, first + PORTION + Math.ceil(height / ROW) + SPARE);
  const shown = ids.slice(Math.max(0, first - SPARE), last);
  if (held !== null && held in places && !shown.includes(held)) shown.push(held);
  // Native views never change their order, so nothing blinks when a row is let go.
  shown.sort();

  return (
    <Animated.ScrollView
      ref={list}
      onScroll={onScroll}
      scrollEventThrottle={16}
      contentOffset={{ x: 0, y: startAt * ROW }}
      style={styles.list}
      contentContainerStyle={styles.content}
      onLayout={({ nativeEvent }) => view.set(nativeEvent.layout.height)}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      fadingEdgeLength={{ start: 0, end: 56 }}
    >
      <View onLayout={({ nativeEvent }) => head.set(nativeEvent.layout.height)}>{header}</View>
      <GestureDetector gesture={pan}>
        <View style={{ height: count * ROW, marginBottom: bottom }}>
          {shown.map((id) => {
            const index = places[id] ?? 0;
            const track = tracks[index];
            return (
              track && (
                <Row
                  key={id}
                  id={id}
                  track={track}
                  index={index}
                  isCurrent={index === current}
                  isSimilar={similarFrom !== null && index >= similarFrom}
                  isCarried={id === carried}
                  surface={surface}
                  removeLabel={removeLabel}
                  drag={drag}
                  onPress={onPress}
                  onMove={onMove}
                  onRemove={onRemove}
                />
              )
            );
          })}
        </View>
      </GestureDetector>
    </Animated.ScrollView>
  );
}

interface RowProps extends Pick<Props, 'surface' | 'removeLabel' | 'onPress' | 'onMove' | 'onRemove'> {
  id: string;
  track: Track;
  index: number;
  isCurrent: boolean;
  isSimilar: boolean;
  isCarried: boolean;
  drag: Drag;
}

const Row = memo(function Row({
  id,
  track,
  index,
  isCurrent,
  isSimilar,
  isCarried,
  surface,
  removeLabel,
  drag,
  onPress,
  onMove,
  onRemove,
}: RowProps) {
  const t = useT();
  const ofSong = useLook((state) => state.surface);
  const y = useSharedValue(index * ROW);
  const lifted = useSharedValue(0);

  // The place of the row in the hand is -1: it follows the finger.
  useAnimatedReaction(
    () => {
      const place = drag.places.get()[id] ?? index;
      const held = drag.held.get();
      if (held === id) return -1;
      return held === null ? place : shifted(place, drag.from.get(), drag.to.get());
    },
    (place, before) => {
      if (place === before) return;
      if (place === -1) {
        lifted.set(withTiming(1, GLIDE));
      } else if (before === null) {
        y.set(place * ROW);
      } else {
        y.set(withTiming(place * ROW, GLIDE));
        lifted.set(withTiming(0, GLIDE));
      }
    },
  );
  useAnimatedReaction(
    () => (drag.held.get() === id ? drag.top.get() : null),
    (top) => {
      if (top !== null) y.set(top);
    },
  );

  const place = useAnimatedStyle(() => ({
    elevation: 6 * lifted.get(),
    transform: [{ translateY: y.get() }, { scale: 1 + 0.025 * lifted.get() }],
  }));
  const plate = useAnimatedStyle(() => ({ opacity: lifted.get() }));

  return (
    <Animated.View style={[styles.row, place]}>
      {isCarried && (
        <Animated.View style={[styles.plate, plate]}>
          <Glass radius={radius.control} tint={surface ?? ofSong} depth={0.96} milk={0.16} />
        </Animated.View>
      )}
      <Pressable
        accessibilityRole={onPress ? 'button' : 'text'}
        accessibilityState={{ selected: isCurrent }}
        accessibilityActions={[
          { name: 'moveUp', label: `${t('player.reorder')} ↑` },
          { name: 'moveDown', label: `${t('player.reorder')} ↓` },
        ]}
        onAccessibilityAction={({ nativeEvent }) =>
          onMove(index, index + (nativeEvent.actionName === 'moveUp' ? -1 : 1))
        }
        onPress={onPress && (() => onPress(index))}
        style={styles.info}
      >
        <View>
          <TrackCover track={track} size={COVER} />
          {isCurrent && <PlayingBars size={COVER} radius={radius.cover} />}
        </View>
        <View style={styles.names}>
          <Text variant="label" numberOfLines={1}>
            {track.title}
          </Text>
          <Text variant="caption" tone="secondary" numberOfLines={1}>
            {isSimilar ? `${artistName(track, t)} · ${t('player.similar')}` : artistName(track, t)}
          </Text>
        </View>
      </Pressable>
      {!isCurrent && (
        <IconButton
          icon={Close}
          label={removeLabel}
          iconSize={18}
          tint={color.tertiary}
          onPress={() => onRemove(index)}
        />
      )}
      <View style={styles.handle} pointerEvents="none">
        <Grip size={22} color={color.tertiary} />
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  list: { marginHorizontal: -ROOM },
  content: { paddingHorizontal: ROOM },
  row: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: ROW,
    flexDirection: 'row',
    alignItems: 'center',
  },
  plate: {
    position: 'absolute',
    left: -WIDER,
    right: -WIDER,
    top: 1,
    bottom: 1,
    borderRadius: radius.control,
    boxShadow: '0 12 26 -6 rgba(0,0,0,0.5)',
  },
  info: { flex: 1, height: '100%', flexDirection: 'row', alignItems: 'center', gap: 12 },
  names: { flex: 1, gap: 1 },
  handle: { width: HANDLE, height: ROW, alignItems: 'center', justifyContent: 'center' },
});
