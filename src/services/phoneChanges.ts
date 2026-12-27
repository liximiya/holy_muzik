import type { ImperativeRouter } from 'expo-router';
import HolyPlayer from 'holy-player';
import { PermissionsAndroid, Platform } from 'react-native';

import {
  describeTrack,
  forgetChanges,
  forgetLyrics,
  forgetTracks,
  forgetWords,
  keepWords,
  setHidden,
} from '@/db/phone';
import { queryClient, refreshLibrary } from '@/lib/queryClient';
import type { Track } from '@/providers/types';
import { loadLikes } from '@/store/likes';

import { PHONE_KEY, phoneSong } from './phoneMusic';
import { describeInQueue, dropFromQueue } from './player/controller';
import { leaveOutOfMixes } from './taste/opinions';

/** Since Android 11 the system itself asks before a file is deleted. */
export const ASKS_ITSELF = Number(Platform.Version) >= 30;

function refresh(): void {
  void queryClient.invalidateQueries({ queryKey: PHONE_KEY });
  refreshLibrary('likes');
  refreshLibrary('playlists');
  refreshLibrary('history');
}

/** Lets the user choose a picture and opens the page where they cut a square out of it. */
export async function chooseSongCover(trackId: string, router: ImperativeRouter): Promise<void> {
  const picture = await HolyPlayer.pickPicture();
  if (!picture) return;
  const { uri, width, height } = picture;
  router.push({
    pathname: '/cover',
    params: { trackId, uri, width: String(width), height: String(height) },
  });
}

/** The song is called and looks differently now: in the lists, in the queue, in the notification. */
async function spread(track: Track, isRenamed: boolean): Promise<void> {
  await describeTrack(track);
  if (isRenamed) await forgetLyrics(track.id);
  await describeInQueue(track);
  // The words are looked for again on the network, and nobody has to wait for them.
  if (isRenamed) void queryClient.resetQueries({ queryKey: ['lyrics', track.id] });
  refresh();
}

/** The user's own name, artist and cover for a song of the phone. The file itself stays as it was. */
export async function editSong(
  track: Track,
  { title, artist, cover }: { title: string; artist: string; cover?: string },
): Promise<void> {
  const changed = { ...track, title: title.trim() || track.title, artist: artist.trim() };
  const isRenamed = changed.title !== track.title || changed.artist !== track.artist;
  if (!isRenamed && !cover) return;
  const unneeded = await keepWords(track.id, {
    ...(changed.title !== track.title && { title: changed.title }),
    ...(changed.artist !== track.artist && { artist: changed.artist }),
    ...(cover && { ownCover: cover }),
  });
  await spread({ ...changed, artworkUrl: cover ?? track.artworkUrl }, isRenamed);
  if (unneeded) await HolyPlayer.forgetPicture(unneeded);
}

/** Everything about the song is again as its file says. */
export async function restoreSong(track: Track): Promise<void> {
  const unneeded = await forgetWords(track.id);
  const original = await phoneSong(track.id);
  if (original) {
    await spread(original, original.title !== track.title || original.artist !== track.artist);
  }
  if (unneeded) await HolyPlayer.forgetPicture(unneeded);
}

/** Takes songs out of the app. Their files stay, and they can be brought back. */
export async function hideSongs(songs: readonly Track[]): Promise<void> {
  const ids = songs.map(({ id }) => id);
  await setHidden(ids, true);
  await forget(ids);
}

export async function showSong(trackId: string): Promise<void> {
  await setHidden([trackId], false);
  refresh();
}

/** Deletes the files themselves. Returns how many of them are gone: the user may still refuse. */
export async function deleteSongs(songs: readonly Track[]): Promise<number> {
  if (!ASKS_ITSELF) {
    const answer = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE);
    if (answer !== PermissionsAndroid.RESULTS.GRANTED) return 0;
  }
  const gone = new Set(await HolyPlayer.deleteDeviceMusic(songs.map(({ sourceId }) => sourceId)));
  const ids = songs.flatMap(({ id, sourceId }) => (gone.has(sourceId) ? id : []));
  if (ids.length > 0) {
    const unneeded = await forgetChanges(ids);
    await forget(ids);
    for (const cover of unneeded) await HolyPlayer.forgetPicture(cover);
  }
  return ids.length;
}

async function forget(ids: readonly string[]): Promise<void> {
  const gone = new Set(ids);
  await dropFromQueue(gone);
  await forgetTracks(ids);
  await leaveOutOfMixes(({ id }) => gone.has(id));
  await loadLikes();
  refresh();
}
