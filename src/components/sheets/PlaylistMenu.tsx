import { useQuery } from '@tanstack/react-query';
import { usePathname, useRouter } from 'expo-router';

import { AddToEnd, Close, Merge, Pencil, Picture, PlayNext, Trash } from '@/components/ui/icons';
import { MenuItem } from '@/components/ui/MenuItem';
import { Text } from '@/components/ui/Text';
import { allPlaylists, playlistById } from '@/db/library';
import { errorKey, useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import { addToQueue, playNext } from '@/services/player/controller';
import { chooseCover, removePlaylist, setCover } from '@/services/playlists';
import { closeSheet, openSheet } from '@/store/sheet';

import { sheetStyles } from './styles';

export function PlaylistMenu({ id, title }: { id: number; title: string }) {
  const t = useT();
  const router = useRouter();
  const path = usePathname();
  const { data = [] } = useQuery({ queryKey: ['library', 'playlists'], queryFn: allPlaylists });
  const playlist = data.find((one) => one.id === id);
  const isEmpty = !playlist?.trackCount;

  /** Closes the menu at once and does the work after it. */
  const act = (action: () => Promise<unknown> | void) => () => {
    closeSheet();
    void Promise.resolve(action()).catch((error: unknown) => showToast({ key: errorKey(error) }));
  };
  const songs = async () => (await playlistById(id))?.tracks ?? [];

  const remove = async () => {
    // From the library the menu opens without the page of the playlist.
    if (path.startsWith('/playlist/')) router.back();
    await removePlaylist(id);
  };

  return (
    <>
      <Text variant="title" numberOfLines={1} style={sheetStyles.title}>
        {title}
      </Text>
      <MenuItem
        icon={PlayNext}
        title={t('track.playNext')}
        disabled={isEmpty}
        onPress={act(async () => {
          await playNext(await songs());
          showToast({ key: 'toast.playNext' });
        })}
      />
      <MenuItem
        icon={AddToEnd}
        title={t('track.addToQueue')}
        disabled={isEmpty}
        onPress={act(async () => {
          await addToQueue(await songs());
          showToast({ key: 'toast.addedToQueue' });
        })}
      />
      <MenuItem
        icon={Pencil}
        title={t('playlist.edit')}
        onPress={act(() => router.push({ pathname: '/playlist/edit/[id]', params: { id: String(id) } }))}
      />
      <MenuItem
        icon={Picture}
        title={t(playlist?.ownCover ? 'playlist.changeCover' : 'playlist.addCover')}
        onPress={act(() => chooseCover(id, router))}
      />
      {playlist?.ownCover && (
        <MenuItem icon={Close} title={t('playlist.removeCover')} onPress={act(() => setCover(id, null))} />
      )}
      <MenuItem
        icon={Merge}
        title={t('playlist.join')}
        disabled={data.length < 2}
        onPress={() => openSheet({ kind: 'join', playlistId: id, title })}
      />
      <MenuItem
        icon={Trash}
        title={t('playlist.delete')}
        onPress={() =>
          openSheet({
            kind: 'question',
            title: t('playlist.deleteQuestion', { title }),
            note: t('playlist.deleteNote'),
            action: t('common.delete'),
            onAgree: () => void remove(),
          })
        }
      />
    </>
  );
}
