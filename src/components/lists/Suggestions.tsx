import { FIRST } from 'holy-player';
import { Pressable, StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/Appear';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Plus, Refresh } from '@/components/ui/icons';
import { RowPlaceholders } from '@/components/ui/Placeholder';
import { PlayingBars } from '@/components/ui/PlayingBars';
import { SectionTitle } from '@/components/ui/Section';
import { Text } from '@/components/ui/Text';
import { TrackCover } from '@/components/ui/TrackCover';
import { addToPlaylist } from '@/db/library';
import { useSuggestions } from '@/hooks/useSuggestions';
import { artistName, errorKey, useT } from '@/i18n';
import { refreshLibrary } from '@/lib/queryClient';
import { showToast } from '@/lib/toast';
import type { Track } from '@/providers/types';
import { playTracks, showCurrent } from '@/services/player/controller';
import { selectTrack, usePlayer } from '@/store/player';
import { openSheet } from '@/store/sheet';
import { color, GUTTER, radius, semibold, size } from '@/theme';

interface Props {
  playlistId: number;
  title: string;
  tracks: readonly Track[];
}

/** Under a playlist: songs that would go well with it. A tap plays one, the plus takes it in. */
export function Suggestions({ playlistId, title, tracks }: Props) {
  const t = useT();
  const { songs, error, isLoading, renew, drop } = useSuggestions(playlistId, tracks);

  const add = (track: Track) => {
    drop(track);
    addToPlaylist(playlistId, [track])
      .then(() => refreshLibrary('playlists'))
      .then(() => showToast({ key: 'toast.addedToPlaylist', params: { title } }))
      .catch((failure: unknown) => showToast({ key: errorKey(failure) }));
  };

  // Nothing is said about a failure: the playlist itself is there, and that is what was opened.
  if (!isLoading && songs.length === 0 && !error) return null;
  return (
    <View style={styles.part}>
      <SectionTitle title={t('suggest.title')} />
      <Text variant="caption" tone="secondary" style={styles.note}>
        {t(tracks.length > 0 ? 'suggest.note' : 'suggest.forEmpty')}
      </Text>
      {isLoading ? (
        <RowPlaceholders count={6} />
      ) : (
        songs.map((track, index) => (
          <Song
            key={track.id}
            track={track}
            isFirst={index === 0 && tracks.length === 0}
            onPlay={() => void playTracks(songs, index, { title: t('suggest.title'), isOffered: true })}
            onAdd={() => add(track)}
          />
        ))
      )}
      <Button
        icon={Refresh}
        title={t('suggest.renew')}
        disabled={isLoading}
        onPress={renew}
        style={styles.renew}
      />
    </View>
  );
}

interface SongProps {
  track: Track;
  /** The arrows of a remote stand on it when the page opens. */
  isFirst: boolean;
  onPlay: () => void;
  onAdd: () => void;
}

function Song({ track, isFirst, onPlay, onAdd }: SongProps) {
  const t = useT();
  const isCurrent = usePlayer((state) => selectTrack(state)?.id === track.id);
  return (
    <Appear>
      <Pressable
        nativeID={isFirst ? FIRST : undefined}
        accessibilityRole="button"
        accessibilityLabel={`${track.title}, ${artistName(track, t)}`}
        android_ripple={{ color: color.pressed }}
        onPress={isCurrent ? showCurrent : onPlay}
        onLongPress={() => openSheet({ kind: 'track', track })}
        style={styles.row}
      >
        <View>
          <TrackCover track={track} size={size.cover} />
          {isCurrent && <PlayingBars size={size.cover} radius={radius.cover} />}
        </View>
        <View style={styles.names}>
          <Text numberOfLines={1} style={styles.title}>
            {track.title}
          </Text>
          <Text variant="caption" tone="secondary" numberOfLines={1}>
            {artistName(track, t)}
          </Text>
        </View>
        <IconButton icon={Plus} label={t('suggest.add')} isRaised iconSize={21} onPress={onAdd} />
      </Pressable>
    </Appear>
  );
}

const styles = StyleSheet.create({
  part: { paddingTop: 30 },
  note: { paddingHorizontal: GUTTER, marginTop: -6, paddingBottom: 8 },
  row: {
    height: size.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingLeft: GUTTER,
    paddingRight: 14,
  },
  names: { flex: 1, gap: 2 },
  title: { fontWeight: semibold },
  renew: { alignSelf: 'center', marginTop: 14 },
});
