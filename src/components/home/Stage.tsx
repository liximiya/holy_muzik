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
import { favouriteArtists, likedTracks } from '@/db/library';
import { useFromUI } from '@/hooks/useFromUI';
import { useRoom } from '@/hooks/useDock';
import { useT } from '@/i18n';
import { artworkAt } from '@/lib/artwork';
import type { Track } from '@/providers/types';
import { playStream, togglePlay } from '@/services/player/controller';
import { useLook } from '@/services/player/look';
import { usePlayer } from '@/store/player';
import { usePlayerView } from '@/store/playerView';
import { GUTTER } from '@/theme';

import { StageCard, type StageItem } from './StageCard';

const GAP = 14;
/** From this width the cards stand in a row from the left edge. */
const WIDE = 600;
const DISCS = 7;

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
  const cardWidth = Math.max(210, Math.min(width - 72, cardHeight * 0.82, 344));
  const side = width >= WIDE ? GUTTER : (width - cardWidth) / 2;
  const step = cardWidth + GAP;

  const scroll = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(scroll);
  const at = useDerivedValue(() => offset.get() / step);
  const [shown, setShown] = useState(0);
  const report = useFromUI(setShown);
  useAnimatedReaction(
    () => Math.round(at.get()),
    (now, before) => {
      if (before !== null && now !== before) report(now);
    },
    [report],
  );
  const picture = items[shown - 1]?.artworkUrl;
  useEffect(() => onShow(picture), [onShow, picture]);

  const isStream = usePlayer((state) => state.isStream && state.wantsToPlay);
  const { data: artists } = useQuery({
    queryKey: ['library', 'history', 'artists', 3],
    queryFn: () => favouriteArtists(3),
  });
  const near = artists?.map(({ name }) => name).join(', ');
  const start = async () => {
    if (usePlayer.getState().isStream) await togglePlay();
    else await playStream(t('home.stream'));
  };
  const stream: StageItem = {
    key: 'stream',
    kind: t('stage.stream'),
    title: t('home.stream'),
    subtitle: near ? t('home.streamNear', { names: near }) : t('home.streamNew'),
    isPlaying: isStream,
    onOpen: () => router.push('/history'),
    onPlay: start,
  };

  const size = { width: cardWidth, height: cardHeight };
  return (
    <Animated.ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={step}
      decelerationRate="fast"
      contentContainerStyle={[styles.row, { paddingHorizontal: side }]}
    >
      <StageCard item={stream} index={0} at={at} {...size}>
        <Orbit songs={songs} isActive={isActive && shown === 0} {...size} />
      </StageCard>
      {items.map((item, index) => (
        <StageCard key={item.key} item={item} index={index + 1} at={at} {...size} />
      ))}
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
  const { data: liked } = useQuery({
    queryKey: ['library', 'likes', 'newest'],
    queryFn: () => likedTracks(40),
  });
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
