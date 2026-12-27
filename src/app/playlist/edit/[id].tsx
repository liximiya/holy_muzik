import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SortableTracks } from '@/components/lists/SortableTracks';
import { Cover } from '@/components/ui/Cover';
import { Close, Picture } from '@/components/ui/icons';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { BELOW_BAR, TopBar } from '@/components/ui/TopBar';
import { Touchable } from '@/components/ui/Touchable';
import { playlistById, renamePlaylist } from '@/db/library';
import { useDock } from '@/hooks/useDock';
import { useTint } from '@/hooks/useTint';
import { errorKey, useT } from '@/i18n';
import { device } from '@/lib/device';
import { refreshLibrary } from '@/lib/queryClient';
import { showToast } from '@/lib/toast';
import { chooseCover, moveSong, playlistKey, removeSongs, setCover } from '@/services/playlists';
import { color, GUTTER, radius, size, typography } from '@/theme';

const COVER = 124;

/** Everything about a playlist that can be changed: its cover, its name and the order of its songs. */
export default function EditPlaylistScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { contentPadding } = useDock();
  const { id } = useLocalSearchParams<{ id: string }>();
  const playlistId = Number(id);
  const { data } = useQuery({
    queryKey: playlistKey(playlistId),
    queryFn: () => playlistById(playlistId),
  });
  const tint = useTint(data?.artworkUrl);
  const hint = device.isTv ? 'playlist.editHintTv' : 'playlist.editHint';

  return (
    <Screen mesh={tint?.mesh} over={<TopBar title={data?.title ?? ''} isScrolled={false} />}>
      {data && (
        <View style={styles.list}>
          <SortableTracks
            tracks={data.tracks}
            bottom={contentPadding}
            surface={tint?.surface}
            removeLabel={t('track.removeFromPlaylist')}
            onMove={(from, to) => void moveSong(playlistId, from, to)}
            onRemove={(index) => {
              const track = data.tracks[index];
              if (track) void removeSongs(playlistId, [track.id]);
            }}
            header={
              <View style={[styles.header, { paddingTop: insets.top + BELOW_BAR + 22 }]}>
                <CoverChoice id={playlistId} artworkUrl={data.artworkUrl} isOwn={data.ownCover !== null} />
                <View style={styles.names}>
                  <Name id={playlistId} title={data.title} />
                  <Text variant="caption" tone="secondary">
                    {t(data.tracks.length > 1 ? hint : 'playlist.editEmpty')}
                  </Text>
                </View>
              </View>
            }
          />
        </View>
      )}
    </Screen>
  );
}

function CoverChoice({ id, artworkUrl, isOwn }: { id: number; artworkUrl: string | null; isOwn: boolean }) {
  const t = useT();
  const router = useRouter();
  const choose = () => {
    chooseCover(id, router).catch((error: unknown) => showToast({ key: errorKey(error) }));
  };
  return (
    <View style={styles.choice}>
      <Touchable
        accessibilityLabel={t(isOwn ? 'playlist.changeCover' : 'playlist.addCover')}
        onPress={choose}
      >
        <Cover url={artworkUrl} size={COVER} radius={radius.card} />
        <View style={styles.sign} pointerEvents="none">
          <View style={styles.disc}>
            <Picture size={20} color={color.ink} strokeWidth={2} />
          </View>
        </View>
      </Touchable>
      {isOwn && (
        <Touchable
          accessibilityLabel={t('playlist.removeCover')}
          pressedScale={0.9}
          hitSlop={4}
          onPress={() => void setCover(id, null)}
          style={styles.remove}
        >
          <View style={styles.cross}>
            <Close size={15} strokeWidth={2.4} />
          </View>
        </Touchable>
      )}
    </View>
  );
}

function Name({ id, title }: { id: number; title: string }) {
  const t = useT();
  const [name, setName] = useState(title);
  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) setName(title);
    else if (trimmed !== title) void renamePlaylist(id, trimmed).then(() => refreshLibrary('playlists'));
  };
  // A page closed in the middle of typing takes the field away before it can lose its focus.
  const saveAtLast = useEffectEvent(save);
  useEffect(() => () => saveAtLast(), []);
  return (
    <TextInput
      value={name}
      // A long name is shown whole; a name has no line breaks of its own.
      multiline
      submitBehavior="blurAndSubmit"
      onChangeText={(text) => setName(text.replace(/\s*\n\s*/g, ' '))}
      onBlur={save}
      accessibilityLabel={t('playlist.name')}
      placeholder={t('playlist.name')}
      placeholderTextColor={color.tertiary}
      selectionColor={color.text}
      maxLength={80}
      returnKeyType="done"
      style={[styles.name, device.isTv && styles.ringed]}
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, paddingHorizontal: GUTTER },
  header: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingBottom: 22 },
  choice: { width: COVER, height: COVER },
  sign: { ...StyleSheet.absoluteFill, alignItems: 'flex-end', justifyContent: 'flex-end', padding: 9 },
  disc: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  remove: {
    position: 'absolute',
    left: -8,
    top: -8,
    width: size.touch,
    height: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Seen over any picture, but quieter than the button that changes it.
  cross: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: 'rgba(0,0,0,0.58)',
  },
  names: { flex: 1, gap: 8 },
  // The ring of a remote goes around the name, and not through its first letter.
  ringed: {
    marginLeft: -12,
    paddingHorizontal: 12,
    paddingTop: 5,
    paddingBottom: 5,
    borderBottomWidth: 0,
    borderRadius: 14,
  },
  name: {
    ...typography.title,
    color: color.text,
    padding: 0,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: color.faint,
  },
});
