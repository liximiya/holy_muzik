import { useQuery } from '@tanstack/react-query';
import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedReaction,
  useAnimatedRef,
  useDerivedValue,
  useScrollOffset,
} from 'react-native-reanimated';

import { Aura } from '@/components/ui/Aura';
import { Halo } from '@/components/ui/Halo';
import { useFavourites } from '@/hooks/useFavourites';
import { useFromUI } from '@/hooks/useFromUI';
import { useInTurn } from '@/hooks/useInTurn';
import { useRoom } from '@/hooks/useDock';
import { useSides } from '@/hooks/useSides';
import { useT } from '@/i18n';
import { artworkAt } from '@/lib/artwork';
import { device } from '@/lib/device';
import type { Track } from '@/providers/types';
import { newestLikesQuery } from '@/services/home';
import { playStream, togglePlay } from '@/services/player/controller';
import { useLook } from '@/services/player/look';
import { usePlayer } from '@/store/player';
import { usePlayerView } from '@/store/playerView';
import { GUTTER } from '@/theme';

import { StageCard, type StageItem } from './StageCard';

const GAP = 14;
/** From this width the cards stand in a row from the left edge. */
const WIDE = 600;
/** On a low screen a card is wider than it is tall: there must be room for its words. */
const LOW_CARD = 300;
const DISCS = 7;
/** Two empty lines: when the words come, nothing will move. */
const UNKNOWN = '\u00a0\n\u00a0';

interface Props {
  /** Everything after the stream. */
  items: readonly StageItem[];
  /** Songs whose covers circle around the light. */
  songs: readonly Track[];
  /** False when the page has scrolled past it. */
  isActive: boolean;
  /** Which picture gives its colours to the page now. */
  onShow: (artworkUrl: string | undefined) => void;
}

/** The first thing on the home screen: large cards to leaf through, and the stream is the first of them. */
export function Stage({ items, songs, isActive, onShow }: Props) {
  const t = useT();
  const router = useRouter();
  const { width, height } = useRoom();
  const cardHeight = Math.max(232, Math.min(420, height * 0.47));
  const cardWidth = Math.min(width - 72, Math.max(LOW_CARD, cardHeight * 0.82), 344);
  const side = width >= WIDE ? GUTTER : (width - cardWidth) / 2;
  const step = cardWidth + GAP;
  /** So many cards after the first one are seen whole. */
  const beside = Math.max(0, (width - side * 2 - cardWidth) / step);
  const sides = useSides();

  const scroll = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(scroll);
  const at = useDerivedValue(() => offset.get() / step);
  const [shown, setShown] = useState(0);
  const report = useFromUI(setShown);
  useAnimatedReaction(
    () => Math.round(at.get()),
    (now, before) => {
      // The arrows of a remote choose the card themselves.
      if (before !== null && now !== before && !device.isTv) report(now);
    },
    [report],
  );
  const picture = items[shown - 1]?.artworkUrl;
  useEffect(() => onShow(picture), [onShow, picture]);

  const isStream = usePlayer((state) => state.isStream && state.wantsToPlay);
  const near = useFavourites()?.slice(0, 3).join(', ');
  const start = async () => {
    if (usePlayer.getState().isStream) await togglePlay();
    else await playStream(t('home.stream'));
  };
  const stream: StageItem = {
    key: 'stream',
    kind: t('stage.stream'),
    title: t('home.stream'),
    subtitle:
      near === undefined ? UNKNOWN : near ? t('home.streamNear', { names: near }) : t('home.streamNew'),
    isPlaying: isStream,
    onOpen: () => router.push('/history'),
    onPlay: start,
  };

  // The first one looks out from behind the stream. The others are needed when the row is pulled.
  const isTurnOf = useInTurn(
    items.map(({ key }) => key),
    Math.ceil(beside + 0.5),
  );
  const card = (index: number) => ({
    index,
    at,
    beside,
    width: cardWidth,
    height: cardHeight,
    onReach: device.isTv ? () => setShown(index) : undefined,
  });
  return (
    <Animated.ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={step}
      decelerationRate="fast"
      style={{ marginLeft: -sides.left, marginRight: -sides.right }}
      contentContainerStyle={[
        styles.row,
        { paddingLeft: side + sides.left, paddingRight: side + sides.right },
      ]}
    >
      <StageCard item={stream} {...card(0)}>
        <Orbit songs={songs} isActive={isActive && shown === 0} width={cardWidth} height={cardHeight} />
      </StageCard>
      {items.map((item, index) =>
        isTurnOf(item.key) ? (
          <StageCard key={item.key} item={item} {...card(index + 1)} />
        ) : (
          <View key={item.key} style={{ width: cardWidth, height: cardHeight }} />
        ),
      )}
    </Animated.ScrollView>
  );
}

/** The light of the app with covers of the user's songs circling around it. */
function Orbit({
  songs,
  isActive,
  width,
  height,
}: {
  songs: readonly Track[];
  isActive: boolean;
  width: number;
  height: number;
}) {
  const look = useLook();
  const isPlaying = usePlayer((state) => state.wantsToPlay);
  const isFocused = useIsFocused();
  const isCovered = usePlayerView((state) => state.isVisible);
  const { data: liked } = useQuery(newestLikesQuery);
  const covers = useMemo(() => {
    const urls = [...(liked ?? []), ...songs].flatMap(({ artworkUrl }) =>
      artworkUrl ? (artworkAt(artworkUrl, 160) ?? []) : [],
    );
    return [...new Set(urls)].slice(0, DISCS);
  }, [liked, songs]);
  const isSeen = isActive && isFocused && !isCovered;
  const ring = Math.min(width * 0.6, height * 0.56);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Aura mesh={look.mesh} veil={0.42} isActive={isSeen} listens originY={0.34} />
      <Halo
        width={ring}
        height={ring * 0.36}
        thickness={ring * 0.02}
        reach={ring * 0.2}
        tint={look.halo}
        covers={covers}
        discRadius={ring * 0.17}
        isLit
        isActive={isSeen}
        listens={isPlaying}
        style={{ position: 'absolute', left: (width - ring) / 2, top: height * 0.32 - ring * 0.18 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: GAP, paddingTop: 10, paddingBottom: 34 },
});
