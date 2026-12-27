import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/Appear';
import { LikeButton } from '@/components/ui/LikeButton';
import { Marquee } from '@/components/ui/Marquee';
import { Text } from '@/components/ui/Text';
import { Touchable } from '@/components/ui/Touchable';
import { artistName, useT } from '@/i18n';
import { device } from '@/lib/device';
import type { Track } from '@/providers/types';
import { useArtistPieces } from '@/services/artists';
import { openArtist } from '@/services/openArtist';
import { selectIsOffered } from '@/services/player/controller';
import { useIsLiked } from '@/store/likes';
import { selectIsOffline, usePlayer } from '@/store/player';

import { DownloadSong } from './DownloadSong';
import { RefuseSong } from './RefuseSong';

const { isTv } = device;
/** Half of the sign between two names. */
const BESIDE = { left: 4, right: 4 };
/** The names can be pressed a little above and below themselves. The ring of a remote goes closely around them. */
const REACH = isTv ? { above: 2, below: 2 } : { above: 4, below: 14 };

interface Props {
  track: Track;
  isActive: boolean;
  hasButtons?: boolean;
}

/** Title and artists. */
export function TrackTitle({ track, isActive, hasButtons = true }: Props) {
  const t = useT();
  const isOffline = usePlayer(selectIsOffline);
  return (
    <View style={styles.row}>
      <Appear key={track.id} y={25} duration={320} style={styles.names}>
        <Marquee isActive={isActive}>
          <Text variant="title" numberOfLines={1}>
            {track.title}
          </Text>
        </Marquee>
        <Marquee isActive={isActive} style={styles.artists}>
          {track.artist && !isOffline ? (
            <Artists track={track} isActive={isActive} />
          ) : (
            <Text tone="secondary" style={styles.artist}>
              {isOffline ? t('player.offline') : artistName(track, t)}
            </Text>
          )}
        </Marquee>
      </Appear>
      {hasButtons && <TrackButtons track={track} />}
    </View>
  );
}

/** Everybody who sings. Each name leads to a page of its own. */
function Artists({ track, isActive }: { track: Track; isActive: boolean }) {
  const t = useT();
  const router = useRouter();
  return useArtistPieces(track.artist, isActive).map(({ text, name }, index) =>
    name ? (
      <Touchable
        key={index}
        accessibilityRole="link"
        accessibilityHint={t('artist.open')}
        hitSlop={BESIDE}
        onPress={() => openArtist(name, router, track.title)}
        style={[styles.artist, isTv && styles.ringed]}
      >
        <Text tone="secondary">{text}</Text>
      </Touchable>
    ) : (
      <Text key={index} tone="secondary" style={[styles.artist, isTv && styles.between]}>
        {signBetween(text)}
      </Text>
    ),
  );
}

function signBetween(text: string) {
  // The ring passes on both sides of it.
  if (isTv) return text.trim().replace(',', '·');
  // An ordinary space at the edge of a text has no width.
  return text.replace(/ /g, '\u00A0');
}

export function TrackButtons({ track }: { track: Track }) {
  const isLiked = useIsLiked(track.id);
  const isOffered = usePlayer(selectIsOffered) && !isLiked;
  return (
    <>
      {isOffered ? <RefuseSong track={track} /> : <DownloadSong track={track} />}
      <LikeButton track={track} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { height: 58, flexDirection: 'row', alignItems: 'center' },
  names: { flex: 1, gap: 2, paddingRight: 8 },
  artists: { marginTop: -REACH.above, marginBottom: -REACH.below },
  artist: { paddingTop: REACH.above, paddingBottom: REACH.below },
  ringed: { marginHorizontal: -4, paddingHorizontal: 4, borderRadius: 12 },
  between: { marginHorizontal: 9 },
});
