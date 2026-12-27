import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Mark } from '@/components/choice/Mark';
import { IconButton } from '@/components/ui/IconButton';
import { Download, Downloaded, More } from '@/components/ui/icons';
import { PlayingBars } from '@/components/ui/PlayingBars';
import { Text } from '@/components/ui/Text';
import { TrackCover } from '@/components/ui/TrackCover';
import { artistName, useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { showCurrent } from '@/services/player/controller';
import { toggleChosen, useChoice } from '@/store/choice';
import { useDownloadStatus } from '@/store/downloads';
import { selectTrack, usePlayer } from '@/store/player';
import { openSheet } from '@/store/sheet';
import { color, GUTTER, radius, semibold, size } from '@/theme';

interface Props {
  track: Track;
  index: number;
  onPress: (index: number) => void;
  /** A long press: several songs of the list are going to be chosen. */
  onChoose: (index: number) => void;
  /** Added after the artist. */
  note?: string;
  playlistId?: number;
}

export const TrackRow = memo(function TrackRow({ track, index, onPress, onChoose, note, playlistId }: Props) {
  const t = useT();
  const isCurrent = usePlayer((state) => selectTrack(state)?.id === track.id);
  const isChoosing = useChoice((state) => state.list !== null);
  const isChosen = useChoice((state) => state.ids.has(track.id));
  const status = useDownloadStatus(track.id);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${track.title}, ${artistName(track, t)}`}
      accessibilityState={isChoosing ? { checked: isChosen } : { selected: isCurrent }}
      android_ripple={{ color: color.pressed }}
      onPress={() => {
        if (isChoosing) toggleChosen(track.id);
        else if (isCurrent) showCurrent();
        else onPress(index);
      }}
      onLongPress={() => onChoose(index)}
      style={styles.row}
    >
      {isChosen && <View style={styles.plate} />}
      <View>
        <TrackCover track={track} size={size.cover} />
        {isCurrent && <PlayingBars size={size.cover} radius={radius.cover} />}
      </View>
      <View style={styles.names}>
        <Text numberOfLines={1} style={styles.title}>
          {track.title}
        </Text>
        <View style={styles.details}>
          {status === 'done' && <Downloaded size={14} color={color.secondary} strokeWidth={2.2} />}
          {(status === 'queued' || status === 'active') && (
            <Download size={14} color={color.secondary} strokeWidth={2.2} />
          )}
          <Text variant="caption" tone="secondary" numberOfLines={1} style={styles.artist}>
            {[artistName(track, t), note].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>
      {isChoosing ? (
        // A row may get another song while the list scrolls, and then nothing has been switched.
        <Mark key={track.id} isChosen={isChosen} />
      ) : (
        <IconButton
          icon={More}
          label={t('track.menu')}
          iconSize={22}
          tint={color.secondary}
          onPress={() => openSheet({ kind: 'track', track, playlistId, onChoose: () => onChoose(index) })}
        />
      )}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    height: size.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingLeft: GUTTER,
    paddingRight: 6,
  },
  // Of a chosen one.
  plate: {
    position: 'absolute',
    left: GUTTER - 12,
    right: GUTTER - 12,
    top: 1,
    bottom: 1,
    borderRadius: radius.control,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  names: { flex: 1, gap: 2 },
  title: { fontWeight: semibold },
  details: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  artist: { flexShrink: 1 },
});
