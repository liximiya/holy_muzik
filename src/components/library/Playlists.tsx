import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { List } from '@/components/lists/List';
import { Button } from '@/components/ui/Button';
import { Cover } from '@/components/ui/Cover';
import { Empty } from '@/components/ui/Empty';
import { IconButton } from '@/components/ui/IconButton';
import { Import, Library, More, Plus } from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import type { PlaylistSummary } from '@/db/library';
import { useDock } from '@/hooks/useDock';
import { useT } from '@/i18n';
import { sourceName } from '@/i18n/sourceName';
import { canImport } from '@/lib/device';
import { playlistsQuery } from '@/services/home';
import { openSheet } from '@/store/sheet';
import { color, GUTTER, semibold, size } from '@/theme';

const COVER = 62;

/** The user's playlists, the one changed last on top. */
export function Playlists() {
  const t = useT();
  const router = useRouter();
  const { contentPadding } = useDock();
  const { data, isSuccess } = useQuery(playlistsQuery);
  return (
    <List
      data={data}
      keyExtractor={({ id }) => String(id)}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: contentPadding }}
      renderItem={({ item }) => <PlaylistRow playlist={item} />}
      ListEmptyComponent={
        isSuccess ? (
          <Empty
            icon={Library}
            title={t('library.noPlaylists')}
            hint={t(canImport ? 'library.noPlaylistsHint' : 'library.noPlaylistsHintTv')}
            action={
              canImport ? (
                <Button icon={Import} title={t('home.import')} onPress={() => router.push('/import')} />
              ) : (
                <Button
                  icon={Plus}
                  title={t('library.newPlaylist')}
                  onPress={() => openSheet({ kind: 'playlistName' })}
                />
              )
            }
          />
        ) : null
      }
    />
  );
}

function PlaylistRow({ playlist }: { playlist: PlaylistSummary }) {
  const t = useT();
  const router = useRouter();
  const { id, title, trackCount, artworkUrl, source } = playlist;
  const note = [t('common.tracks', { count: trackCount }), source && sourceName(source, t)]
    .filter(Boolean)
    .join(' · ');
  const openMenu = () => openSheet({ kind: 'playlist', playlistId: id, title });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${note}`}
      android_ripple={{ color: color.pressed }}
      onPress={() => router.push({ pathname: '/playlist/[id]', params: { id: String(id) } })}
      onLongPress={openMenu}
      style={styles.row}
    >
      <Cover url={artworkUrl} size={COVER} radius={16} />
      <View style={styles.names}>
        <Text numberOfLines={1} style={styles.title}>
          {title}
        </Text>
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          {note}
        </Text>
      </View>
      <IconButton
        icon={More}
        label={t('playlist.menu')}
        iconSize={22}
        tint={color.secondary}
        onPress={openMenu}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    height: size.row + 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
    paddingLeft: GUTTER,
    paddingRight: 6,
  },
  names: { flex: 1, gap: 3 },
  title: { fontWeight: semibold, fontSize: 17 },
});
