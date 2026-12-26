import { AndroidHaptics, performAndroidHapticsAsync } from 'expo-haptics';
import { create } from 'zustand';

import type { Track } from '@/providers/types';

/** The list in which songs are being chosen. */
export interface ChoiceList {
  tracks: readonly Track[];
  /** What the queue is called when they are played. */
  title: string;
  /** The user's own playlist: songs can be taken out of it. */
  playlistId?: number;
}

interface Choice {
  /** Null while nothing is being chosen. */
  list: ChoiceList | null;
  ids: ReadonlySet<string>;
  /** The song touched last. */
  last: string | null;
}

const NOTHING: Choice = { list: null, ids: new Set(), last: null };

/** Several songs of one list, chosen to do the same with all of them. */
export const useChoice = create<Choice>()(() => NOTHING);

/**
 * A long press: the first one begins the choice, and the next ones take everything between the song
 * touched last and this one.
 */
export function choose(list: ChoiceList, index: number): void {
  const { list: before, ids, last } = useChoice.getState();
  const track = list.tracks[index];
  if (!track) return;
  void performAndroidHapticsAsync(AndroidHaptics.Long_Press);
  const from = before && last ? list.tracks.findIndex(({ id }) => id === last) : -1;
  const start = from < 0 ? index : Math.min(from, index);
  const between = list.tracks.slice(start, Math.max(from, index) + 1);
  useChoice.setState({
    list,
    ids: new Set([...(before ? ids : []), ...between.map(({ id }) => id)]),
    last: track.id,
  });
}

/** A tap while songs are being chosen. The choice ends together with its last song. */
export function toggleChosen(trackId: string): void {
  const ids = new Set(useChoice.getState().ids);
  if (!ids.delete(trackId)) ids.add(trackId);
  if (ids.size === 0) stopChoosing();
  else useChoice.setState({ ids, last: trackId });
}

export function chooseAll(): void {
  const { list } = useChoice.getState();
  if (list) useChoice.setState({ ids: new Set(list.tracks.map(({ id }) => id)), last: null });
}

export function stopChoosing(): void {
  if (useChoice.getState().list) useChoice.setState(NOTHING);
}

/** In the order of the list, not in that of the taps. */
export function chosenIn({ list, ids }: Pick<Choice, 'list' | 'ids'>): Track[] {
  return list?.tracks.filter(({ id }) => ids.has(id)) ?? [];
}
