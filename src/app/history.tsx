import { useQuery } from '@tanstack/react-query';

import { ShuffleButton } from '@/components/lists/ShuffleButton';
import { TrackListScreen } from '@/components/lists/TrackListScreen';
import { Empty } from '@/components/ui/Empty';
import { Clock } from '@/components/ui/icons';
import { recentTracks } from '@/db/library';
import { useT } from '@/i18n';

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
      corner={data.length > 1 && <ShuffleButton tracks={data} title={title} isOver />}
      empty={<Empty icon={Clock} title={t('library.emptyHistory')} hint={t('library.emptyHistoryHint')} />}
    />
  );
}
