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

import { Row } from './Row';

const GAP = 14;
/** Under a cover. */
const NAMES = 54;
/** The ring of a remote goes around the names too, and not right along their letters. */
const RIM = 6;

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
      style={[styles.card, { width: size + RIM * 2 }]}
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
    <Row
      items={items}
      keyOf={(item) => `${item.source}:${item.kind}:${item.sourceId}`}
      width={size}
      height={size + NAMES}
      gap={GAP}
      side={GUTTER}
    >
      {(item) => (
        <Card
          title={item.title}
          subtitle={item.subtitle}
          cover={
            <Cover
              url={item.artworkUrl ?? null}
              size={size}
              radius={radius.tile}
              isFace={item.kind === 'artist'}
            />
          }
          size={size}
          isCentred={item.kind === 'artist'}
          onPress={() => openCollection(item, router)}
        />
      )}
    </Row>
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
    <Row
      items={tracks}
      keyOf={(track) => track.id}
      width={size}
      height={size + NAMES}
      gap={GAP}
      side={GUTTER}
    >
      {(track, index) => (
        <TrackCard track={track} size={size} onPlay={() => void playTracks(tracks, index, { title })} />
      )}
    </Row>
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
  card: { margin: -RIM, padding: RIM, borderRadius: radius.tile + RIM },
  title: { marginTop: 10 },
});
