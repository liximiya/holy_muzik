import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { LikeButton } from '@/components/ui/LikeButton';
import { Marquee } from '@/components/ui/Marquee';
import { Text } from '@/components/ui/Text';
import { artistName, useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { openArtist } from '@/services/openArtist';
import { selectIsOffline, usePlayer } from '@/store/player';

import { DownloadSong } from './DownloadSong';

interface Props {
  track: Track;
  isActive: boolean;
  hasButtons?: boolean;
}

/** Title and artist; the artist leads to their page. */
export function TrackTitle({ track, isActive, hasButtons = true }: Props) {
  const t = useT();
  const router = useRouter();
  const isOffline = usePlayer(selectIsOffline);
  return (
    <View style={styles.row}>
      <Animated.View key={track.id} entering={FadeInDown.duration(320)} style={styles.names}>
        <Marquee isActive={isActive}>
          <Text variant="title" numberOfLines={1}>
            {track.title}
          </Text>
        </Marquee>
        <Pressable
          accessibilityRole="link"
          accessibilityHint={t('artist.open')}
          hitSlop={{ top: 4, bottom: 12, right: 24 }}
          disabled={!track.artist}
          onPress={() => openArtist(track, router)}
          style={styles.artist}
        >
          <Text tone="secondary" numberOfLines={1}>
            {isOffline ? t('player.offline') : artistName(track, t)}
          </Text>
        </Pressable>
      </Animated.View>
      {hasButtons && <TrackButtons track={track} />}
    </View>
  );
}

export function TrackButtons({ track }: { track: Track }) {
  return (
    <>
      <DownloadSong track={track} />
      <LikeButton track={track} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { height: 58, flexDirection: 'row', alignItems: 'center' },
  names: { flex: 1, gap: 2, paddingRight: 8 },
  artist: { alignSelf: 'flex-start', maxWidth: '100%' },
});
