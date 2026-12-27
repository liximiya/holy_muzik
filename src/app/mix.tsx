import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { DownloadAll } from '@/components/lists/DownloadAll';
import { TrackListScreen } from '@/components/lists/TrackListScreen';
import { Empty } from '@/components/ui/Empty';
import { IconButton } from '@/components/ui/IconButton';
import { AddToList, Check, Note } from '@/components/ui/icons';
import { createPlaylist } from '@/db/library';
import { useMixes, useMixTracks } from '@/hooks/useMixes';
import { useLanguage, useT } from '@/i18n';
import { mixName, mixNote } from '@/i18n/mixName';
import { formatDate } from '@/lib/format';
import { refreshLibrary } from '@/lib/queryClient';
import { showToast } from '@/lib/toast';

/** A playlist put together for the user: tomorrow or on Monday there will be another one in its place. */
export default function MixScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Mix key={id} id={id} />;
}

function Mix({ id }: { id: string }) {
  const t = useT();
  const language = useLanguage();
  const mix = useMixes()?.find((one) => one.id === id);
  const { data: tracks, isLoading } = useMixTracks(id);
  const [savedAt, setSavedAt] = useState<number>();
  const isSaved = mix !== undefined && savedAt === mix.madeAt;
  const title = mixName(id, t);

  /** Whoever likes it as it is can keep it. */
  const save = async () => {
    if (!mix || !tracks || isSaved) return;
    const date = formatDate(new Date(mix.madeAt), language);
    await createPlaylist(`${title}, ${date}`, tracks, { artworkUrl: mix.artworkUrl ?? undefined });
    setSavedAt(mix.madeAt);
    refreshLibrary('playlists');
    showToast({ key: 'toast.saved' });
  };

  return (
    <TrackListScreen
      title={title}
      subtitle={mix && mixNote(mix, t)}
      artworkUrl={mix?.artworkUrl}
      hasPhoto={id === 'week' || id.startsWith('day.')}
      isOffered
      tracks={tracks}
      isLoading={isLoading}
      empty={<Empty icon={Note} title={t('mix.gone')} hint={t('mix.goneHint')} />}
      actions={
        <>
          <IconButton
            icon={isSaved ? Check : AddToList}
            label={t(isSaved ? 'collection.saved' : 'collection.save')}
            isRaised
            disabled={isSaved}
            onPress={() => void save()}
          />
          {tracks && <DownloadAll tracks={tracks} />}
        </>
      }
    />
  );
}
