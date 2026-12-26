import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { PartView } from 'holy-player';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Extrapolation,
  FadeIn,
  interpolate,
  useAnimatedRef,
  useAnimatedStyle,
  useScrollOffset,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LatestRelease } from '@/components/artist/LatestRelease';
import { Picture } from '@/components/lists/Hero';
import { PlayRow } from '@/components/lists/PlayRow';
import { CollectionShelf } from '@/components/lists/Shelf';
import { TopBar } from '@/components/lists/TrackListScreen';
import { TrackRow } from '@/components/lists/TrackRow';
import { Failure } from '@/components/ui/Failure';
import { IconButton } from '@/components/ui/IconButton';
import { Radio } from '@/components/ui/icons';
import { RowPlaceholders } from '@/components/ui/Placeholder';
import { Screen } from '@/components/ui/Screen';
import { SectionTitle } from '@/components/ui/Section';
import { Text } from '@/components/ui/Text';
import { useChoosing } from '@/hooks/useChoosing';
import { useDock, useRoom } from '@/hooks/useDock';
import { useTint } from '@/hooks/useTint';
import { errorKey, useLanguage, useT } from '@/i18n';
import { formatCount } from '@/lib/format';
import { showToast } from '@/lib/toast';
import type { CollectionSummary, Release, SourceId, Track } from '@/providers/types';
import { artistQuery } from '@/services/artists';
import { playTracks } from '@/services/player/controller';
import { similarTracks } from '@/services/player/similar';
import { GUTTER } from '@/theme';

type Params = { name: string; source?: SourceId; id?: string; cover?: string };

const NO_TRACKS: Track[] = [];
const TOP_SONGS = 5;

/** The page of an artist: the photo, the hits, everything they have released, and who is like them. */
export default function ArtistScreen() {
  const t = useT();
  const language = useLanguage();
  const router = useRouter();
  const { name, source, id, cover } = useLocalSearchParams<Params>();
  const { data, error, isLoading, refetch } = useQuery(
    artistQuery({ name, ref: source && id ? { source, sourceId: id } : undefined }),
  );
  const { width, height } = useRoom();
  const { contentPadding } = useDock();

  const title = data?.name ?? name;
  const photo = data?.artworkUrl ?? cover;
  const tint = useTint(photo);
  const tracks = data?.tracks ?? NO_TRACKS;
  const { albums, singles } = useMemo(() => bySize(data?.releases ?? []), [data]);

  const insets = useSafeAreaInsets();
  // Without a photo the name begins right under the way back.
  const photoHeight = photo ? Math.min(width * 1.12, height * 0.6) : insets.top + 78;
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(scroll);
  const [isScrolled, setScrolled] = useState(false);
  // The photo lags behind the page and sinks into the dark.
  const away = useAnimatedStyle(() => ({
    opacity: interpolate(offset.get(), [photoHeight * 0.35, photoHeight], [1, 0], Extrapolation.CLAMP),
    transform: [{ translateY: Math.max(0, offset.get()) * 0.42 }],
  }));

  const onPress = (index: number) => void playTracks(tracks, index, { title });
  const popular = useMemo(() => tracks.slice(0, TOP_SONGS), [tracks]);
  const onChoose = useChoosing(popular, title);
  const radio = () => {
    const seeds = tracks.slice(0, 3);
    similarTracks(seeds)
      .then((found) =>
        playTracks([...seeds.slice(0, 1), ...found], 0, { title: t('artist.radio', { name: title }) }),
      )
      .catch((reason: unknown) => showToast({ key: errorKey(reason) }));
  };
  const allSongs = () =>
    data &&
    router.push({
      pathname: '/collection',
      params: { source: data.source, kind: 'artist', id: data.sourceId, title, cover: photo },
    });

  return (
    <Screen mesh={tint?.mesh} melt={isScrolled ? 46 : 0} over={<TopBar title={title} isSolid={isScrolled} />}>
      <Animated.ScrollView
        ref={scroll}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={64}
        onScroll={({ nativeEvent }) => setScrolled(nativeEvent.contentOffset.y > photoHeight - 60)}
        contentContainerStyle={{ paddingBottom: contentPadding }}
      >
        <Animated.View style={[{ height: photoHeight }, away]}>
          <Picture url={photo} width={width} height={photoHeight} />
        </Animated.View>
        <View style={photo ? styles.head : undefined}>
          <View style={styles.names}>
            <Text
              accessibilityRole="header"
              numberOfLines={2}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              style={styles.name}
            >
              {title}
            </Text>
            {data?.listeners ? (
              <Animated.View entering={FadeIn.duration(300)}>
                <Text tone="secondary">
                  {t('artist.listeners', { count: formatCount(data.listeners, language) })}
                </Text>
              </Animated.View>
            ) : null}
          </View>
          {tracks.length > 0 && (
            <PlayRow tracks={tracks} title={title} tint={tint?.halo}>
              <IconButton icon={Radio} label={t('artist.radio', { name: title })} isRaised onPress={radio} />
            </PlayRow>
          )}
        </View>

        {isLoading && <RowPlaceholders />}
        {error && <Failure error={error} onRetry={() => void refetch()} />}
        {data && (
          <Animated.View entering={FadeIn.duration(300)} style={styles.parts}>
            {tracks.length > 0 && (
              <PartView>
                <SectionTitle title={t('artist.popular')} onPress={allSongs} />
                {popular.map((track, index) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={index}
                    onPress={onPress}
                    onChoose={onChoose}
                  />
                ))}
              </PartView>
            )}
            {data.releases[0] && <LatestRelease release={data.releases[0]} />}
            <Part title={t('artist.albums')} items={albums} />
            <Part title={t('artist.singles')} items={singles} size={124} />
            <Part title={t('artist.playlists')} items={data.playlists} />
            <Part title={t('artist.similar')} items={data.similar} size={112} />
            <Part title={t('artist.appearsOn')} items={data.appearsOn} size={124} />
          </Animated.View>
        )}
      </Animated.ScrollView>
    </Screen>
  );
}

function Part({ title, items, size }: { title: string; items: readonly CollectionSummary[]; size?: number }) {
  if (items.length === 0) return null;
  return (
    <PartView>
      <SectionTitle title={title} />
      <CollectionShelf items={items} size={size} />
    </PartView>
  );
}

function bySize(releases: readonly Release[]) {
  // Under a cover on the artist's own page the year says more than their name.
  const dated = releases.map((release) => ({
    ...release,
    subtitle: release.date.slice(0, 4) || release.subtitle,
  }));
  return {
    albums: dated.filter(({ type }) => type === 'album'),
    singles: dated.filter(({ type }) => type === 'single'),
  };
}

const styles = StyleSheet.create({
  head: { marginTop: -118 },
  names: { paddingHorizontal: GUTTER, gap: 4 },
  name: { fontSize: 46, lineHeight: 52, fontWeight: '700', letterSpacing: -1.6 },
  parts: { gap: 22, marginTop: 8 },
});
