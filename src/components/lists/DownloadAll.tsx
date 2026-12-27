import { useShallow } from 'zustand/react/shallow';

import { DownloadButton } from '@/components/ui/DownloadButton';
import { useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import type { Track } from '@/providers/types';
import { download, removeDownloads } from '@/services/downloads';
import { progressOf, stageOf, useDownloads } from '@/store/downloads';
import { openSheet } from '@/store/sheet';
import { color } from '@/theme';

interface Props {
  tracks: readonly Track[];
  /** Hidden when all of them are there. */
  isForMissing?: boolean;
}

/** Puts all the songs of a list on the phone. */
export function DownloadAll({ tracks, isForMissing = false }: Props) {
  const t = useT();
  const { stage, part } = useDownloads(useShallow((state) => progressOf(state.items, tracks)));
  const mine = tracks.filter((track) => track.source !== 'local');
  if (mine.length === 0 || (isForMissing && stage === 'done')) return null;

  const start = async () => {
    const count = await download(mine);
    if (count > 0) showToast({ key: 'toast.downloading', params: { count } });
  };
  const stop = () => {
    const { items } = useDownloads.getState();
    void removeDownloads(mine.filter(({ id }) => stageOf(items[id]) === 'coming').map(({ id }) => id));
  };
  const remove = () =>
    openSheet({
      kind: 'question',
      title: t('collection.removeQuestion'),
      note: t('collection.removeNote'),
      action: t('common.delete'),
      onAgree: () => void removeDownloads(mine.map(({ id }) => id)),
    });

  return (
    <DownloadButton
      stage={stage}
      part={part}
      label={t(
        stage === 'none'
          ? 'collection.download'
          : stage === 'coming'
            ? 'collection.stopDownload'
            : 'collection.removeDownload',
      )}
      tint={color.text}
      iconSize={24}
      isRaised
      onPress={stage === 'none' ? () => void start() : stage === 'coming' ? stop : remove}
    />
  );
}
