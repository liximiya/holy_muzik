import { useQuery } from '@tanstack/react-query';

import { Heart, Plus } from '@/components/ui/icons';
import { MenuItem } from '@/components/ui/MenuItem';
import { Text } from '@/components/ui/Text';
import { addToPlaylist, allPlaylists } from '@/db/library';
import { useT } from '@/i18n';
import { refreshLibrary } from '@/lib/queryClient';
import { showToast } from '@/lib/toast';
import type { Track } from '@/providers/types';
import { stopChoosing } from '@/store/choice';
import { changeLikes } from '@/store/likes';
import { closeSheet, openSheet } from '@/store/sheet';

import { sheetStyles } from './styles';

export function ChoosePlaylist({ tracks }: { tracks: readonly Track[] }) {
  const t = useT();
  const { data: playlists = [] } = useQuery({ queryKey: ['library', 'playlists'], queryFn: allPlaylists });

  const add = async (id: number, title: string) => {
    closeSheet();
    stopChoosing();
    await addToPlaylist(id, tracks);
    refreshLibrary('playlists');
    showToast({ key: 'toast.addedToPlaylist', params: { title } });
  };

  return (
    <>
      <Text variant="title" style={sheetStyles.title}>
        {t('playlist.choose')}
      </Text>
      <MenuItem
        icon={Plus}
        title={t('library.newPlaylist')}
        onPress={() => openSheet({ kind: 'playlistName', tracks })}
      />
      <MenuItem
        icon={Heart}
        title={t('library.liked')}
        onPress={() => {
          closeSheet();
          stopChoosing();
          void changeLikes(tracks, true).then(() =>
            showToast({ key: 'toast.liked', params: { count: tracks.length } }),
          );
        }}
      />
      {playlists.map((playlist) => (
        <MenuItem
          key={playlist.id}
          cover={playlist.artworkUrl}
          title={playlist.title}
          note={t('common.tracks', { count: playlist.trackCount })}
          onPress={() => void add(playlist.id, playlist.title)}
        />
      ))}
    </>
  );
}
