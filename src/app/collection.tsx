import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { DownloadAll } from '@/components/lists/DownloadAll';
import { TrackListScreen } from '@/components/lists/TrackListScreen';
import { Button } from '@/components/ui/Button';
import { Empty } from '@/components/ui/Empty';
import { Failure } from '@/components/ui/Failure';
import { IconButton } from '@/components/ui/IconButton';
import { AddToList, Check, Note } from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import { createPlaylist, savedPlaylistId } from '@/db/library';
import { useT } from '@/i18n';
import { sourceName } from '@/i18n/sourceName';
import { queryClient, refreshLibrary } from '@/lib/queryClient';
import { showToast } from '@/lib/toast';
import type { CollectionKind, CollectionRef, SourceId } from '@/providers/types';
import { collectionKey, loadCollection } from '@/services/collections';
import { GUTTER } from '@/theme';

type Params = { source: SourceId; kind: CollectionKind; id: string; title?: string; cover?: string };

/** A playlist, album, artist or chart of any service. */
export default function CollectionScreen() {
  const t = useT();
  const router = useRouter();
  const { source, kind, id, title, cover } = useLocalSearchParams<Params>();
  const ref: CollectionRef = { source, kind, sourceId: id };
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: collectionKey(ref),
    queryFn: ({ signal }) => loadCollection(ref, signal),
  });
  const savedKey = ['library', 'playlists', 'saved', source, kind, id];
  const { data: savedId } = useQuery({ queryKey: savedKey, queryFn: () => savedPlaylistId(ref) });
  const isSaved = savedId !== undefined && savedId !== null;

  /** Spotify gives only the beginning of a long playlist this way. */
  const isPart = source === 'spotify' && kind === 'playlist' && data?.truncated === true;
  const loadWhole = () => {
    if (data) router.push({ pathname: '/whole', params: { id, title: data.title, cover: data.artworkUrl } });
  };
  const save = async () => {
    if (!data || isSaved) return;
    if (isPart) return loadWhole();
    await createPlaylist(data.title, data.tracks, { ref, artworkUrl: data.artworkUrl });
    refreshLibrary('playlists');
    await queryClient.invalidateQueries({ queryKey: savedKey });
    showToast({ key: 'toast.saved' });
  };
  return (
    <TrackListScreen
      title={data?.title ?? title ?? ''}
      // The service's own playlists would otherwise read "Spotify · Spotify".
      subtitle={[...new Set([sourceName(source, t), data?.subtitle])].filter(Boolean).join(' · ')}
      artworkUrl={data?.artworkUrl ?? cover}
      tracks={data?.tracks}
      isLoading={isLoading}
      empty={
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Empty icon={Note} title={t('library.emptyPlaylist')} />
        )
      }
      actions={
        <>
          <IconButton
            icon={isSaved ? Check : AddToList}
            label={t(isSaved ? 'collection.saved' : 'collection.save')}
            isRaised
            disabled={isSaved}
            onPress={() => void save()}
          />
          {data && <DownloadAll tracks={data.tracks} />}
        </>
      }
      footer={
        isPart ? (
          <View style={styles.rest}>
            <Text variant="caption" tone="secondary" align="center">
              {t('import.truncated', { count: data.tracks.length })}
            </Text>
            <Button title={t('import.whole')} onPress={loadWhole} />
          </View>
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  rest: { alignItems: 'center', gap: 14, padding: GUTTER },
});
