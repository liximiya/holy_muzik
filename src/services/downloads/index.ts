import HolyPlayer from 'holy-player';
import { PermissionsAndroid, Platform } from 'react-native';

import { forgetDownloads, rememberDownloads } from '@/db/library';
import { artworkAt } from '@/lib/artwork';
import { refreshLibrary } from '@/lib/queryClient';
import type { Track } from '@/providers/types';
import { PLAYER_COVER_PX } from '@/services/artwork';
import { saveLyricsOfDownloads } from '@/services/lyrics';
import { replaceDownloads, updateDownloads, useDownloads } from '@/store/downloads';

export function followDownloads(): void {
  HolyPlayer.addListener('onDownloads', ({ items }) => {
    const known = useDownloads.getState().items;
    const isAnyFinished = items.some(({ id, status }) => status === 'done' && known[id]?.status !== 'done');
    updateDownloads(items);
    if (isAnyFinished) void saveLyricsOfDownloads();
  });
}

/** Compares the saved state with reality and continues what was interrupted. */
export async function refreshDownloads(): Promise<void> {
  replaceDownloads(await HolyPlayer.getDownloads());
  await saveLyricsOfDownloads();
}

export async function download(tracks: readonly Track[]): Promise<number> {
  const { items } = useDownloads.getState();
  const wanted = tracks.filter((track) => {
    if (track.source === 'local') return false;
    const status = items[track.id]?.status;
    return status === undefined || status === 'failed';
  });
  if (wanted.length === 0) return 0;
  await askForNotifications();
  await rememberDownloads(wanted);
  updateDownloads(wanted.map((track) => ({ id: track.id, status: 'queued', percent: 0 })));
  await HolyPlayer.download(
    JSON.stringify(
      wanted.map((track) => ({ ...track, cover: artworkAt(track.artworkUrl, PLAYER_COVER_PX) })),
    ),
  );
  refreshLibrary('downloads');
  return wanted.length;
}

export async function removeDownloads(ids: string[]): Promise<void> {
  updateDownloads(ids.map((id) => ({ id, status: 'removed' })));
  await HolyPlayer.removeDownloads(ids);
  await forgetDownloads(ids);
  refreshLibrary('downloads');
}

/** Only for the progress of downloads; music controls are shown without this permission. */
async function askForNotifications(): Promise<void> {
  if (Platform.OS !== 'android' || Platform.Version < 33) return;
  await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
}
