import { useQuery } from '@tanstack/react-query';
import { useCallback, type ReactElement, type ReactNode } from 'react';

import { DownloadAll } from '@/components/lists/DownloadAll';
import { List } from '@/components/lists/List';
import { PlayRow } from '@/components/lists/PlayRow';
import { TrackRow } from '@/components/lists/TrackRow';
import { Empty } from '@/components/ui/Empty';
import type { Icon as IconType } from '@/components/ui/icons';
import { RowPlaceholders } from '@/components/ui/Placeholder';
import { useChoosing } from '@/hooks/useChoosing';
import { useDock } from '@/hooks/useDock';
import { useTint } from '@/hooks/useTint';
import { useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { playTracks } from '@/services/player/controller';
import { useSavedCover } from '@/store/downloads';

interface Props {
  queryKey: readonly string[];
  load: () => Promise<Track[]>;
  title: string;
  icon: IconType;
  empty: string;
  hint: string;
  /** A button for whoever has nothing here yet. */
  action?: ReactNode;
  /** Whether there is a button that saves all of them on the phone. */
  canDownload?: boolean | 'missing';
}

/** Songs the user has gathered: liked or saved on the phone. */
export function Songs({ queryKey, load, title, icon, empty, hint, action, canDownload }: Props) {
  // Without the wrapping `load` would get what belongs to the query as its own arguments.
  const { data, isLoading } = useQuery({ queryKey, queryFn: () => load() });
  return (
    <SongList
      tracks={data}
      title={title}
      canDownload={canDownload}
      empty={
        isLoading ? <RowPlaceholders /> : <Empty icon={icon} title={empty} hint={hint} action={action} />
      }
    />
  );
}

export function SongList({
  tracks,
  title,
  empty,
  footer,
  canDownload = false,
}: {
  tracks: readonly Track[] | undefined;
  title: string;
  empty: ReactElement;
  footer?: ReactElement;
  canDownload?: Props['canDownload'];
}) {
  const t = useT();
  const first = tracks?.[0];
  const saved = useSavedCover(first?.id);
  const tint = useTint(saved ?? first?.artworkUrl);
  const { contentPadding } = useDock();
  const onPress = useCallback(
    (index: number) => {
      if (tracks) void playTracks(tracks, index, { title });
    },
    [tracks, title],
  );
  const onChoose = useChoosing(tracks, title);
  return (
    <List
      data={tracks}
      keyExtractor={(track) => track.id}
      contentContainerStyle={{ paddingBottom: contentPadding }}
      ListHeaderComponent={
        tracks && tracks.length > 0 ? (
          <PlayRow
            tracks={tracks}
            title={title}
            tint={tint?.halo}
            note={t('common.tracks', { count: tracks.length })}
          >
            {canDownload && <DownloadAll tracks={tracks} isForMissing={canDownload === 'missing'} />}
          </PlayRow>
        ) : null
      }
      ListEmptyComponent={empty}
      ListFooterComponent={footer}
      renderItem={({ item, index }) => (
        <TrackRow track={item} index={index} onPress={onPress} onChoose={onChoose} />
      )}
    />
  );
}
