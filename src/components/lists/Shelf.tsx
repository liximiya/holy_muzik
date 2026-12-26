import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Cover } from '@/components/ui/Cover';
import { PlayingBars } from '@/components/ui/PlayingBars';
import { Text } from '@/components/ui/Text';
import { Touchable } from '@/components/ui/Touchable';
import { TrackCover } from '@/components/ui/TrackCover';
import { artistName, useT } from '@/i18n';
import type { CollectionSummary, Track } from '@/providers/types';
import { openCollection } from '@/services/openArtist';
import { playTracks, showCurrent } from '@/services/player/controller';
import { selectTrack, usePlayer } from '@/store/player';
import { openSheet } from '@/store/sheet';
import { GUTTER, radius } from '@/theme';

import { List } from './List';

const GAP = 14;
/** Names under a cover, and air above it. */
const NAMES = 54;
const AIR = 6;

interface CardProps {
  title: string;
  subtitle?: string;
  cover: ReactNode;
  size: number;
  isCentred?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}

export function Card({ title, subtitle, cover, size, isCentred = false, onPress, onLongPress }: CardProps) {
  const align = isCentred ? 'center' : 'left';
  return (
    <Touchable
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      onPress={onPress}
      onLongPress={onLongPress}
      style={{ width: size }}
    >
      {cover}
      <Text variant="label" numberOfLines={1} align={align} style={styles.title}>
        {title}
      </Text>
      {subtitle && (
        <Text variant="caption" tone="secondary" numberOfLines={1} align={align}>
          {subtitle}
        </Text>
      )}
    </Touchable>
  );
}

const Gap = () => <View style={{ width: GAP }} />;

/** Playlists, albums or artists in one scrolling line. */
export function CollectionShelf({
  items,
  size = 148,
}: {
  items: readonly CollectionSummary[];
  size?: number;
}) {
  const router = useRouter();
  return (
    <View style={{ height: size + NAMES + AIR }}>
      <List
        horizontal
        data={items}
        keyExtractor={(item) => `${item.source}:${item.kind}:${item.sourceId}`}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={Gap}
        renderItem={({ item }) => (
          <Card
            title={item.title}
            subtitle={item.subtitle}
            cover={
              <Cover
                url={item.artworkUrl}
                size={size}
                radius={item.kind === 'artist' ? size / 2 : radius.tile}
              />
            }
            size={size}
            isCentred={item.kind === 'artist'}
            onPress={() => openCollection(item, router)}
          />
        )}
      />
    </View>
  );
}

interface TrackShelfProps {
  tracks: readonly Track[];
  title: string;
  size?: number;
}

/** Songs in one scrolling line; a tap plays the line from that song. */
export function TrackShelf({ tracks, title, size = 132 }: TrackShelfProps) {
  return (
    <View style={{ height: size + NAMES + AIR }}>
      <List
        horizontal
        data={tracks}
        keyExtractor={(track) => track.id}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={Gap}
        renderItem={({ item, index }) => (
          <TrackCard track={item} size={size} onPlay={() => void playTracks(tracks, index, { title })} />
        )}
      />
    </View>
  );
}

function TrackCard({ track, size, onPlay }: { track: Track; size: number; onPlay: () => void }) {
  const t = useT();
  const isCurrent = usePlayer((state) => selectTrack(state)?.id === track.id);
  return (
    <Card
      title={track.title}
      subtitle={artistName(track, t)}
      cover={
        <View>
          <TrackCover track={track} size={size} radius={radius.tile} />
          {isCurrent && <PlayingBars size={size} radius={radius.tile} />}
        </View>
      }
      size={size}
      onPress={isCurrent ? showCurrent : onPlay}
      onLongPress={() => openSheet({ kind: 'track', track })}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: GUTTER, paddingTop: AIR },
  title: { marginTop: 10 },
});
