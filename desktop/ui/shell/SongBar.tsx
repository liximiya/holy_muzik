import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { MINI_COVER_RADIUS } from '@/components/dock/MiniPlayer';
import { IconButton } from '@/components/ui/IconButton';
import { LikeButton } from '@/components/ui/LikeButton';
import { Lyrics, Queue } from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import { TrackCover } from '@/components/ui/TrackCover';
import { useDock } from '@/hooks/useDock';
import { artistName, useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { selectIsOffline, usePlayer } from '@/store/player';
import { openness, openPlayer, usePlayerView } from '@/store/playerView';
import { openSheet } from '@/store/sheet';
import { color, size } from '@/theme';

import { Buttons, Loudness } from './controls';
import { actions } from './hotkeys';
import { Seek } from './Seek';

/** A bar any narrower has only the sign of the volume, without its line. */
const FOR_VOLUME = 900;

/** The song along the lower edge of the window: its name, its buttons exactly in the middle, and the rest. */
export const RailSong = memo(function SongBar({ track }: { track: Track; travel: number }) {
  const t = useT();
  const { mini } = useDock();
  const isOffline = usePlayer(selectIsOffline);
  const isCovered = usePlayerView((state) => state.isVisible);
  // As soon as the player starts to open, its own cover takes off from this very place.
  const cover = useAnimatedStyle(() => ({ opacity: openness.get() > 0.001 ? 0 : 1 }));
  return (
    <View style={[styles.row, { height: mini.height }]} {...({ dataSet: { main: 'yes' } } as object)}>
      <View style={styles.side}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('player.open')}: ${track.title}, ${artistName(track, t)}`}
          onPress={() => openPlayer()}
          onLongPress={() => openSheet({ kind: 'track', track })}
          style={styles.info}
        >
          <Animated.View style={cover}>
            <TrackCover track={track} size={size.miniCover} radius={MINI_COVER_RADIUS} />
          </Animated.View>
          <View style={styles.names}>
            <Text variant="label" numberOfLines={1}>
              {track.title}
            </Text>
            <Text variant="caption" tone="secondary" numberOfLines={1}>
              {isOffline ? t('player.offline') : artistName(track, t)}
            </Text>
          </View>
        </Pressable>
        <LikeButton track={track} iconSize={22} />
      </View>
      <View style={styles.middle}>
        <Buttons />
        <View style={styles.seek}>
          <Seek isActive={!isCovered} />
        </View>
      </View>
      <View style={[styles.side, styles.end]}>
        <IconButton
          icon={Lyrics}
          label={t('player.lyrics')}
          iconSize={21}
          tint={color.secondary}
          onPress={actions.lyrics}
          style={styles.button}
        />
        <IconButton
          icon={Queue}
          label={t('player.queue')}
          iconSize={21}
          tint={color.secondary}
          onPress={actions.queue}
          style={styles.button}
        />
        <Loudness hasLine={mini.width >= FOR_VOLUME} />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 22, gap: 20 },
  side: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 },
  end: { justifyContent: 'flex-end' },
  info: { flexShrink: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  names: { flexShrink: 1, minWidth: 0 },
  middle: {
    flexGrow: 1.3,
    flexShrink: 1,
    flexBasis: 220,
    maxWidth: 560,
    alignItems: 'center',
    paddingTop: 6,
  },
  seek: { alignSelf: 'stretch', marginTop: -4 },
  button: { width: 40, height: 40 },
});
