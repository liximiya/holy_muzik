import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { PartView } from 'holy-player';
import { useCallback, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedRef } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArtistShelf } from '@/components/home/ArtistShelf';
import { ChartCard } from '@/components/home/ChartCard';
import { Stage } from '@/components/home/Stage';
import { Tiles } from '@/components/home/Tiles';
import { useStageItems } from '@/components/home/useStageItems';
import { CollectionShelf, TrackShelf } from '@/components/lists/Shelf';
import { Glass } from '@/components/ui/Glass';
import { IconButton } from '@/components/ui/IconButton';
import { Gear, Link } from '@/components/ui/icons';
import { Screen } from '@/components/ui/Screen';
import { SectionTitle } from '@/components/ui/Section';
import { Text } from '@/components/ui/Text';
import { Touchable } from '@/components/ui/Touchable';
import { Wordmark } from '@/components/ui/Wordmark';
import { favouriteArtists, recentTracks } from '@/db/library';
import { useDock } from '@/hooks/useDock';
import { useTint } from '@/hooks/useTint';
import { useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { useNewReleases } from '@/services/artists';
import { collectionKey, loadCollection } from '@/services/collections';
import { moodQuery, seasonOf } from '@/services/moods';
import { openCollection } from '@/services/openArtist';
import { similarTracks } from '@/services/player/similar';
import { useShowcase, LOCAL_CHART } from '@/services/showcase';
import { useOnTabPress } from '@/store/tabPress';
import { GUTTER } from '@/theme';

const HOUR = 60 * 60_000;
const NO_TRACKS: readonly Track[] = [];

export default function HomeScreen() {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { contentPadding } = useDock();

  const scroll = useAnimatedRef<Animated.ScrollView>();
  const [isStageSeen, setStageSeen] = useState(true);
  useOnTabPress(
    0,
    useCallback(() => scroll.current?.scrollTo({ y: 0, animated: true }), [scroll]),
  );

  const { data: recent = NO_TRACKS } = useQuery({
    queryKey: ['library', 'history'],
    queryFn: () => recentTracks(20),
  });
  const { data: artists = [] } = useQuery({
    queryKey: ['library', 'history', 'artists', 14],
    queryFn: () => favouriteArtists(14),
  });
  const news = useNewReleases();
  const showcase = useShowcase();
  const { data: chart } = useQuery({
    queryKey: collectionKey(LOCAL_CHART),
    queryFn: ({ signal }) => loadCollection(LOCAL_CHART, signal),
    staleTime: 6 * HOUR,
  });
  const season = seasonOf(new Date());
  const { data: seasonal = [] } = useQuery(moodQuery(season));
  // Similar to what the user has put on, not to what the app has offered.
  const { data: chosen } = useQuery({
    queryKey: ['library', 'history', 'chosen'],
    queryFn: () => recentTracks(1, 'chosen'),
  });
  const seed = chosen?.[0];
  const { data: similar = NO_TRACKS } = useQuery({
    queryKey: ['similar', seed?.id],
    queryFn: ({ signal }) => (seed ? similarTracks([seed], [], signal) : []),
    enabled: seed !== undefined,
    staleTime: 6 * HOUR,
  });

  const items = useStageItems({ seed, similar, release: news[0], chart, season, seasonal, showcase });
  // The page takes the colours of the card in the middle of the stage.
  const [picture, setPicture] = useState<string>();
  const mesh = useTint(picture)?.mesh;

  return (
    <Screen mesh={mesh} originY={0.36} melt={8}>
      <Animated.ScrollView
        ref={scroll}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={64}
        onScroll={({ nativeEvent }) => setStageSeen(nativeEvent.contentOffset.y < height * 0.4)}
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: contentPadding }}
      >
        <View style={styles.header}>
          <Wordmark height={38} />
          <IconButton
            icon={Gear}
            label={t('tab.settings')}
            isRaised
            onPress={() => router.push('/settings')}
          />
        </View>
        <Stage
          items={items}
          songs={recent.length > 0 ? recent : (chart?.tracks ?? NO_TRACKS)}
          isActive={isStageSeen}
          onShow={setPicture}
        />
        <Tiles />

        <View style={styles.parts}>
          {recent.length > 0 && (
            <PartView>
              <SectionTitle title={t('home.recent')} onPress={() => router.push('/history')} />
              <TrackShelf tracks={recent} title={t('home.recent')} />
            </PartView>
          )}
          {chart && chart.tracks.length > 0 && (
            <PartView style={styles.chart}>
              <SectionTitle title={t('home.chart')} onPress={() => openCollection(chart, router)} />
              <ChartCard tracks={chart.tracks} title={t('home.chart')} />
            </PartView>
          )}
          {news.length > 0 && (
            <PartView>
              <SectionTitle title={t('home.news')} />
              <CollectionShelf items={news} size={164} />
            </PartView>
          )}
          {seed && similar.length > 0 && (
            <PartView>
              <SectionTitle title={t('home.similar', { title: seed.title })} />
              <TrackShelf tracks={similar} title={t('home.similar', { title: seed.title })} />
            </PartView>
          )}
          {artists.length > 2 && (
            <PartView>
              <SectionTitle title={t('home.artists')} />
              <ArtistShelf names={artists.map(({ name }) => name)} />
            </PartView>
          )}
          {seasonal.length > 0 && (
            <PartView>
              <SectionTitle
                title={t(`mood.${season}`)}
                onPress={() => router.push({ pathname: '/mood', params: { id: season } })}
              />
              <CollectionShelf items={seasonal.slice(0, 12)} />
            </PartView>
          )}
          {showcase.length > 0 && (
            <PartView>
              <SectionTitle title={t('home.playlists')} />
              <CollectionShelf items={showcase} />
            </PartView>
          )}
          <Touchable
            accessibilityLabel={t('home.import')}
            onPress={() => router.push('/import')}
            style={styles.importing}
          >
            <Glass />
            <Link size={28} strokeWidth={1.8} />
            <View style={styles.names}>
              <Text variant="heading">{t('home.import')}</Text>
              <Text variant="caption" tone="secondary">
                {t('home.importHint')}
              </Text>
            </View>
          </Touchable>
        </View>
      </Animated.ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  names: { flex: 1, gap: 3 },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: GUTTER,
  },
  parts: { gap: 30, marginTop: 30 },
  chart: { gap: 6 },
  importing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 20,
    marginHorizontal: GUTTER - 6,
  },
});
