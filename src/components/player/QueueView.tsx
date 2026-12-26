import { useState } from 'react';

import { SortableTracks } from '@/components/lists/SortableTracks';
import { useT } from '@/i18n';
import { moveInQueue, removeFromQueue, skipTo } from '@/services/player/controller';
import { usePlayer } from '@/store/player';

export function QueueView() {
  const t = useT();
  const queue = usePlayer((state) => state.queue);
  const current = usePlayer((state) => state.index);
  const similarFrom = usePlayer((state) => state.similarFrom);
  const [startAt] = useState(() => Math.max(0, current - 1));
  return (
    <SortableTracks
      tracks={queue}
      current={current}
      similarFrom={similarFrom}
      startAt={startAt}
      bottom={32}
      removeLabel={t('player.remove')}
      onPress={(index) => void skipTo(index)}
      onMove={(from, to) => void moveInQueue(from, to)}
      onRemove={(index) => void removeFromQueue(index)}
    />
  );
}
