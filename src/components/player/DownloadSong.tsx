import { DownloadButton } from '@/components/ui/DownloadButton';
import { useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { download, removeDownloads } from '@/services/downloads';
import { stageOf, useDownloads } from '@/store/downloads';

export function DownloadSong({ track }: { track: Track }) {
  const t = useT();
  const item = useDownloads((state) => state.items[track.id]);
  if (track.source === 'local') return null;
  const stage = stageOf(item);
  return (
    <DownloadButton
      stage={stage}
      part={(item?.percent ?? 0) / 100}
      label={t(stage === 'none' ? 'track.download' : 'track.removeDownload')}
      onPress={() => void (stage === 'none' ? download([track]) : removeDownloads([track.id]))}
    />
  );
}
