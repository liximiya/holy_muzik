import { createPlaylist } from '@/db/library';
import { refreshLibrary } from '@/lib/queryClient';

import { addFavourites } from './favourites';
import type { FoundList } from './files';
import { matchList } from './matchList';

export interface Brought {
  /** So many songs have been found by the services. */
  found: number;
  /** The new playlists. */
  playlists: number[];
}

/** Keeps lists out of a file: the liked songs among the liked ones here, and the rest as playlists. */
export async function bringLists(
  lists: readonly FoundList[],
  onProgress: (done: number, found: number) => void,
  signal: AbortSignal,
): Promise<Brought> {
  const brought: Brought = { found: 0, playlists: [] };
  let done = 0;
  for (const { title, isLiked, songs } of lists) {
    const tracks = await matchList(
      songs,
      (now, found) => onProgress(done + now, brought.found + found),
      signal,
    );
    // Half of a list would look like all of it.
    if (signal.aborted) break;
    done += songs.length;
    brought.found += tracks.length;
    if (tracks.length === 0) continue;
    if (isLiked) await addFavourites(tracks);
    else brought.playlists.push(await createPlaylist(title, tracks));
  }
  if (brought.playlists.length > 0) refreshLibrary('playlists');
  return brought;
}
