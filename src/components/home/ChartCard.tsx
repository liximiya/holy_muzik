import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Glass } from '@/components/ui/Glass';
import { IconButton } from '@/components/ui/IconButton';
import { More } from '@/components/ui/icons';
import { PlayingBars } from '@/components/ui/PlayingBars';
import { Text } from '@/components/ui/Text';
import { TrackCover } from '@/components/ui/TrackCover';
import { useRoom } from '@/hooks/useDock';
import { artistName, useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { playTracks, showCurrent } from '@/services/player/controller';
import { selectTrack, usePlayer } from '@/store/player';
import { openSheet } from '@/store/sheet';
import { color, GUTTER, radius } from '@/theme';

const IN_COLUMN = 4;
const COLUMNS = 5;
const ROW = 66;
const COVER = 50;
/** So much of the next column is seen: otherwise nobody would know that it is there. */
const PEEK = 34;
const WIDEST = 360;

/** The songs of the day with their places, on one piece of glass: four at a glance, twenty to leaf through. */
export function ChartCard({ tracks, title }: { tracks: readonly Track[]; title: string }) {
  const { width } = useRoom();
  const card = width - (GUTTER - 6) * 2;
  const column = Math.min(WIDEST, card - PEEK);
  // The rest of the columns are made when somebody starts to leaf, with a finger or with the arrows.
  const [isWhole, setWhole] = useState(false);
  const columns = Array.from({ length: isWhole ? COLUMNS : Math.ceil(card / column) + 1 }, (_, place) =>
    tracks.slice(place * IN_COLUMN, (place + 1) * IN_COLUMN),
  );
  return (
    <View style={styles.card}>
      <Glass />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={column}
        decelerationRate="fast"
        onScrollBeginDrag={() => setWhole(true)}
        contentContainerStyle={styles.columns}
      >
        {columns.map((songs, place) => (
          <View key={place} style={{ width: column }}>
            {songs.map((track, index) => (
              <Place
                key={track.id}
                track={track}
                place={place * IN_COLUMN + index + 1}
                onReach={() => setWhole(true)}
                onPlay={() => void playTracks(tracks, place * IN_COLUMN + index, { title })}
              />
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

interface PlaceProps {
  track: Track;
  place: number;
  onReach: () => void;
  onPlay: () => void;
}

function Place({ track, place, onReach, onPlay }: PlaceProps) {
  const t = useT();
  const isCurrent = usePlayer((state) => selectTrack(state)?.id === track.id);
  const openMenu = () => openSheet({ kind: 'track', track });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${place}. ${track.title}, ${artistName(track, t)}`}
      android_ripple={{ color: color.pressed }}
      onPress={isCurrent ? showCurrent : onPlay}
      onLongPress={openMenu}
      onFocus={onReach}
      style={styles.row}
    >
      <Text style={styles.place} align="center">
        {place}
      </Text>
      <View>
        <TrackCover track={track} size={COVER} radius={radius.cover} />
        {isCurrent && <PlayingBars size={COVER} radius={radius.cover} />}
      </View>
      <View style={styles.names}>
        <Text variant="label" numberOfLines={1}>
          {track.title}
        </Text>
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          {artistName(track, t)}
        </Text>
      </View>
      <IconButton
        icon={More}
        label={t('track.menu')}
        iconSize={21}
        tint={color.secondary}
        onPress={openMenu}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: GUTTER - 6, borderRadius: radius.card, overflow: 'hidden' },
  columns: { paddingVertical: 8 },
  row: { height: ROW, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 6 },
  place: {
    width: 34,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  names: { flex: 1, gap: 1 },
});
