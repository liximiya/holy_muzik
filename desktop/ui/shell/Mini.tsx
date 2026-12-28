import { StyleSheet, View } from 'react-native';

import { Aura } from '@/components/ui/Aura';
import { IconButton } from '@/components/ui/IconButton';
import { LikeButton } from '@/components/ui/LikeButton';
import { Next, Pause, Play, Previous } from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import { TrackCover } from '@/components/ui/TrackCover';
import { SeekBar } from '@/components/player/SeekBar';
import { artistName, useT } from '@/i18n';
import { useLook } from '@/services/player/look';
import { useCurrentTrack, usePlayer } from '@/store/player';
import { color } from '@/theme';

import { Large } from '../icons';
import { actions, setMini } from './hotkeys';
import { useWords } from './words';

/** Only the song, in a small window above all the others. It is moved by its cover and its name. */
export function Mini() {
  const t = useT();
  const words = useWords();
  const track = useCurrentTrack();
  const mesh = useLook((state) => state.mesh);
  const wantsToPlay = usePlayer((state) => state.wantsToPlay);
  if (!track) return null;
  return (
    <View style={[StyleSheet.absoluteFill, styles.window]}>
      <Aura mesh={mesh} veil={0.45} listens />
      <View style={styles.row}>
        <View style={[styles.song, DRAG]}>
          <TrackCover track={track} size={56} radius={12} />
          <View style={styles.names}>
            <Text variant="label" numberOfLines={1}>
              {track.title}
            </Text>
            <Text variant="caption" tone="secondary" numberOfLines={1}>
              {artistName(track, t)}
            </Text>
          </View>
        </View>
        <IconButton
          icon={Previous}
          label={words.skip}
          iconSize={22}
          onPress={actions.previous}
          style={styles.button}
        />
        <IconButton
          icon={wantsToPlay ? Pause : Play}
          label={words.play}
          iconSize={28}
          isFilled
          onPress={actions.toggle}
          style={styles.button}
        />
        <IconButton
          icon={Next}
          label={words.skip}
          iconSize={22}
          onPress={actions.next}
          style={styles.button}
        />
      </View>
      <View style={styles.lower}>
        <LikeButton track={track} />
        <View style={styles.seek}>
          <SeekBar isActive />
        </View>
        <IconButton
          icon={Large}
          label={words.large}
          iconSize={20}
          onPress={() => setMini(false)}
          style={styles.button}
        />
      </View>
    </View>
  );
}

const DRAG = { WebkitAppRegion: 'drag' } as object;

const styles = StyleSheet.create({
  window: {
    zIndex: 50,
    backgroundColor: color.background,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 4,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  song: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  names: { flex: 1, gap: 1 },
  button: { width: 40, height: 40 },
  lower: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  seek: { flex: 1 },
});
