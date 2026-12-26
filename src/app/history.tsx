import { useQuery } from '@tanstack/react-query';

import { TrackListScreen } from '@/components/lists/TrackListScreen';
import { Empty } from '@/components/ui/Empty';
import { IconButton } from '@/components/ui/IconButton';
import { Clock, Shuffle } from '@/components/ui/icons';
import { recentTracks } from '@/db/library';
import { useT } from '@/i18n';
import { playTracks } from '@/services/player/controller';

/** Everything that has been playing lately. */
export default function HistoryScreen() {
  const t = useT();
  const title = t('library.history');
  const { data = [], isLoading } = useQuery({
    queryKey: ['library', 'history', 'all'],
    queryFn: () => recentTracks(200),
  });
  return (
    <TrackListScreen
      title={title}
      hasLight
      tracks={data}
      isLoading={isLoading}
      corner={
        data.length > 1 && (
          <IconButton
            icon={Shuffle}
            label={t('collection.shuffle')}
            isRaised
            isOver
            onPress={() => void playTracks(data, 0, { title, shuffle: true })}
          />
        )
      }
      empty={<Empty icon={Clock} title={t('library.emptyHistory')} hint={t('library.emptyHistoryHint')} />}
    />
  );
}
