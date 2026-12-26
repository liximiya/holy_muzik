import type { ImperativeRouter } from 'expo-router';
import HolyPlayer from 'holy-player';

import {
  addToPlaylist,
  deletePlaylist,
  moveInPlaylist,
  playlistById,
  removeFromPlaylist,
  setOwnCover,
} from '@/db/library';
import { queryClient, refreshLibrary } from '@/lib/queryClient';
import { mergeTracks } from '@/providers/matching';
import type { Track } from '@/providers/types';

type Playlist = NonNullable<Awaited<ReturnType<typeof playlistById>>>;

export const playlistKey = (id: number) => ['library', 'playlists', id] as const;

/** Lets the user choose a picture and opens the page where they cut a square out of it. */
export async function chooseCover(id: number, router: ImperativeRouter): Promise<void> {
  const picture = await HolyPlayer.pickPicture();
  if (!picture) return;
  const { uri, width, height } = picture;
  router.push({
    pathname: '/cover',
    params: { playlistId: String(id), uri, width: String(width), height: String(height) },
  });
}

/** Without a picture the playlist goes back to the cover it had by itself. */
export async function setCover(id: number, picture: string | null): Promise<void> {
  const before = await setOwnCover(id, picture);
  refreshLibrary('playlists');
  if (before && before !== picture) await HolyPlayer.forgetPicture(before);
}

export async function removePlaylist(id: number): Promise<void> {
  const cover = await setOwnCover(id, null);
  await deletePlaylist(id);
  refreshLibrary('playlists');
  if (cover) await HolyPlayer.forgetPicture(cover);
}

/** Changes the list on the screen at once; the database follows. */
function show(id: number, change: (tracks: Track[]) => Track[]): void {
  queryClient.setQueryData<Playlist | null>(playlistKey(id), (playlist) => {
    if (!playlist) return playlist;
    const tracks = change(playlist.tracks);
    return { ...playlist, tracks, trackCount: tracks.length };
  });
}

export async function moveSong(id: number, from: number, to: number): Promise<void> {
  const tracks = queryClient.getQueryData<Playlist | null>(playlistKey(id))?.tracks;
  const song = tracks?.[from];
  const other = tracks?.[to];
  if (!song || !other || from === to) return;
  show(id, (now) => {
    const rest = now.filter((track) => track !== song);
    rest.splice(to, 0, song);
    return rest;
  });
  await moveInPlaylist(id, song.id, other.id);
  refreshLibrary('playlists');
}

export async function removeSongs(id: number, trackIds: readonly string[]): Promise<void> {
  const gone = new Set(trackIds);
  show(id, (now) => now.filter((track) => !gone.has(track.id)));
  await removeFromPlaylist(id, trackIds);
  refreshLibrary('playlists');
}

/** Songs of one playlist that another one lacks. The same recording from two services is one song. */
export function missingIn(kept: readonly Track[], others: readonly Track[]): Track[] {
  const known = kept.map((track) => ({ ...track, foundOn: [track.source] }));
  return mergeTracks(known, others).slice(kept.length);
}

/** Puts the songs of one playlist at the end of another. */
export async function joinPlaylists(into: number, from: number, isLastUse: boolean): Promise<void> {
  const [target, source] = await Promise.all([playlistById(into), playlistById(from)]);
  if (!target || !source) return;
  await addToPlaylist(into, missingIn(target.tracks, source.tracks));
  if (isLastUse) await removePlaylist(from);
  refreshLibrary('playlists');
}
