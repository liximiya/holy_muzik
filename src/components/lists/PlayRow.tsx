import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { IconButton } from '@/components/ui/IconButton';
import { Shuffle } from '@/components/ui/icons';
import { PlayDisc } from '@/components/ui/PlayDisc';
import { Text } from '@/components/ui/Text';
import { useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { playTracks, togglePlay } from '@/services/player/controller';
import { useIsListPlaying } from '@/store/player';
import { GUTTER } from '@/theme';

interface Props {
  tracks: readonly Track[];
  /** What the queue will be called. */
  title: string;
  tint?: string;
  /** Said next to the button. */
  note?: string;
  /** The app has put this list together. */
  isOffered?: boolean;
  /** More buttons after "Shuffle". */
  children?: ReactNode;
}

/** What every list of songs begins with: the button that starts it, and what else can be done with all of it. */
export function PlayRow({ tracks, title, tint, note, isOffered, children }: Props) {
  const t = useT();
  const isMine = useIsListPlaying(title, tracks);
  return (
    <View style={styles.row}>
      <PlayDisc
        isFirst
        label={t('collection.play')}
        isPlaying={isMine}
        tint={tint}
        onPress={() => void (isMine ? togglePlay() : playTracks(tracks, 0, { title, isOffered }))}
      />
      <Text variant="label" tone="secondary" numberOfLines={1} style={styles.note}>
        {note}
      </Text>
      <IconButton
        icon={Shuffle}
        label={t('collection.shuffle')}
        isRaised
        onPress={() => void playTracks(tracks, 0, { title, isOffered, shuffle: true })}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: GUTTER,
    paddingVertical: 16,
  },
  note: { flex: 1, paddingLeft: 4 },
});
