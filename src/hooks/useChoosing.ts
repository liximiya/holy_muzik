import { useCallback, useEffect } from 'react';

import type { Track } from '@/providers/types';
import { choose, stopChoosing } from '@/store/choice';

/** For a list in which several songs can be chosen: what a long press on one of them does. */
export function useChoosing(tracks: readonly Track[] | undefined, title: string, playlistId?: number) {
  // The list has gone, and the choice goes with it.
  useEffect(() => stopChoosing, []);
  return useCallback(
    (index: number) => {
      if (tracks) choose({ tracks, title, playlistId }, index);
    },
    [tracks, title, playlistId],
  );
}
