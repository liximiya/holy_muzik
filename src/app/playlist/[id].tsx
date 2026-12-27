import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { DownloadAll } from '@/components/lists/DownloadAll';
import { Suggestions } from '@/components/lists/Suggestions';
import { TrackListScreen } from '@/components/lists/TrackListScreen';
import { Empty } from '@/components/ui/Empty';
import { IconButton } from '@/components/ui/IconButton';
import { Library, More, Pencil } from '@/components/ui/icons';
import { playlistById } from '@/db/library';
import { useT } from '@/i18n';
import { playlistKey } from '@/services/playlists';
import { openSheet } from '@/store/sheet';

/** The user's own playlist. */
export default function PlaylistScreen() {
  const t = useT();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const playlistId = Number(id);
  const { data, isLoading } = useQuery({
    queryKey: playlistKey(playlistId),
    queryFn: () => playlistById(playlistId),
  });

  return (
    <TrackListScreen
      title={data?.title ?? ''}
      artworkUrl={data?.artworkUrl}
      tracks={data?.tracks}
      isLoading={isLoading}
      playlistId={playlistId}
      footer={
        data ? <Suggestions playlistId={playlistId} title={data.title} tracks={data.tracks} /> : undefined
      }
      empty={
        <Empty icon={Library} title={t('library.emptyPlaylist')} hint={t('library.emptyPlaylistHint')} />
      }
      actions={
        data && (
          <>
            <IconButton
              icon={Pencil}
              label={t('playlist.edit')}
              isRaised
              onPress={() => router.push({ pathname: '/playlist/edit/[id]', params: { id } })}
            />
            <DownloadAll tracks={data.tracks} />
          </>
        )
      }
      corner={
        <IconButton
          icon={More}
          label={t('common.more')}
          isRaised
          isOver
          onPress={() => openSheet({ kind: 'playlist', playlistId, title: data?.title ?? '' })}
        />
      }
    />
  );
}
