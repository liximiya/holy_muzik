import { create } from 'zustand';

import { likedIds, setLiked } from '@/db/library';
import { refreshLibrary } from '@/lib/queryClient';
import type { Track } from '@/providers/types';

/** Ids only: every row of every list asks whether its track is liked. */
export const useLikes = create<{ ids: ReadonlySet<string> }>()(() => ({ ids: new Set() }));

export async function loadLikes(): Promise<void> {
  useLikes.setState({ ids: new Set(await likedIds()) });
}

export function useIsLiked(trackId: string | undefined): boolean {
  return useLikes((state) => trackId !== undefined && state.ids.has(trackId));
}

/** The heart changes at once; the database catches up. */
export async function changeLikes(tracks: readonly Track[], liked: boolean): Promise<void> {
  const ids = new Set(useLikes.getState().ids);
  for (const track of tracks) {
    if (liked) ids.add(track.id);
    else ids.delete(track.id);
  }
  useLikes.setState({ ids });
  try {
    await setLiked(tracks, liked);
  } catch (error) {
    await loadLikes();
    throw error;
  }
  refreshLibrary('likes');
}

export function toggleLike(track: Track): Promise<void> {
  return changeLikes([track], !useLikes.getState().ids.has(track.id));
}
