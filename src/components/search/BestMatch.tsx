import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Cover } from '@/components/ui/Cover';
import { Glass } from '@/components/ui/Glass';
import { PlayDisc } from '@/components/ui/PlayDisc';
import { Text } from '@/components/ui/Text';
import { Touchable } from '@/components/ui/Touchable';
import { TrackCover } from '@/components/ui/TrackCover';
import { useTint } from '@/hooks/useTint';
import { artistName, useLanguage, useT } from '@/i18n';
import { formatCount } from '@/lib/format';
import type { CollectionSummary, Track } from '@/providers/types';
import { artistQuery } from '@/services/artists';
import { openCollection } from '@/services/openArtist';
import { playTracks, showCurrent, togglePlay } from '@/services/player/controller';
import { useSavedCover } from '@/store/downloads';
import { selectTrack, useIsListPlaying, usePlayer } from '@/store/player';
import { openSheet } from '@/store/sheet';
import { color, GUTTER, radius } from '@/theme';

const COVER = 88;

interface SongProps {
  track: Track;
  /** Found by a line of the song, not by its name. */
  isByLyrics: boolean;
  onPlay: () => void;
}

type Props = { artist: CollectionSummary; onOpen: () => void } | SongProps;

/** What the user most likely meant, large, on a piece of glass. */
export function BestMatch(props: Props) {
  return 'artist' in props ? <Artist {...props} /> : <Song {...props} />;
}

function Artist({ artist, onOpen }: { artist: CollectionSummary; onOpen: () => void }) {
  const t = useT();
  const language = useLanguage();
  const router = useRouter();
  // Loaded in advance: whoever has found an artist will most likely open their page.
  const { data } = useQuery(artistQuery({ name: artist.title, ref: artist }));
  const isMine = useIsListPlaying(artist.title, data?.tracks);
  const photo = data?.artworkUrl ?? artist.artworkUrl;
  const tint = useTint(photo);
  return (
    <Animated.View entering={FadeIn.duration(260)} style={styles.card}>
      <Glass tint={tint?.glow} depth={0.42} milk={0.14} />
      <Touchable
        accessibilityLabel={`${artist.title}, ${t('search.artist')}`}
        onPress={() => {
          Keyboard.dismiss();
          onOpen();
          openCollection({ ...artist, artworkUrl: photo }, router);
        }}
        style={styles.info}
      >
        <Cover url={photo} size={COVER} radius={COVER / 2} />
        <View style={styles.names}>
          <Text variant="title" numberOfLines={2}>
            {artist.title}
          </Text>
          <Text variant="caption" tone="secondary" numberOfLines={2}>
            {data?.listeners
              ? t('artist.listeners', { count: formatCount(data.listeners, language) })
              : t('search.artist')}
          </Text>
        </View>
      </Touchable>
      {data && data.tracks.length > 0 && (
        <PlayDisc
          size={52}
          hitSlop={14}
          label={t('collection.play')}
          isPlaying={isMine}
          tint={tint?.halo}
          onPress={() => {
            Keyboard.dismiss();
            onOpen();
            void (isMine ? togglePlay() : playTracks(data.tracks, 0, { title: artist.title }));
          }}
        />
      )}
    </Animated.View>
  );
}

function Song({ track, isByLyrics, onPlay }: SongProps) {
  const t = useT();
  const isCurrent = usePlayer((state) => selectTrack(state)?.id === track.id);
  const wantsToPlay = usePlayer((state) => state.wantsToPlay);
  const saved = useSavedCover(track.id);
  const tint = useTint(saved ?? track.artworkUrl);
  return (
    <Animated.View entering={FadeIn.duration(260)} style={styles.card}>
      <Glass tint={tint?.glow} depth={0.42} milk={0.14} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${track.title}, ${track.artist}`}
        android_ripple={{ color: color.pressed }}
        onPress={isCurrent ? showCurrent : onPlay}
        onLongPress={() => openSheet({ kind: 'track', track })}
        style={styles.info}
      >
        <TrackCover track={track} size={COVER} radius={radius.tile} />
        <View style={styles.names}>
          <Text variant="title" numberOfLines={2}>
            {track.title}
          </Text>
          <Text tone="secondary" numberOfLines={1}>
            {artistName(track, t)}
          </Text>
          {isByLyrics && (
            <Text variant="caption" tone="tertiary">
              {t('search.byLyrics')}
            </Text>
          )}
        </View>
      </Pressable>
      <PlayDisc
        size={52}
        hitSlop={14}
        label={t(isCurrent && wantsToPlay ? 'player.pause' : 'player.play')}
        isPlaying={isCurrent && wantsToPlay}
        tint={tint?.halo}
        onPress={isCurrent ? () => void togglePlay() : onPlay}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: GUTTER - 6,
    marginTop: 16,
    marginBottom: 12,
    padding: 14,
  },
  info: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 16 },
  names: { flex: 1, gap: 3 },
});
