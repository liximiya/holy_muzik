import HolyPlayer, { type DownloadInfo } from 'holy-player';
import { PermissionsAndroid, Platform } from 'react-native';

import { downloadedIds, forgetDownloads, rememberDownloads, savedTracks } from '@/db/library';
import { artworkAt } from '@/lib/artwork';
import { refreshLibrary } from '@/lib/queryClient';
import type { Track } from '@/providers/types';
import { SAVED_COVER_PX } from '@/services/artwork';
import { saveLyricsOfDownloads } from '@/services/lyrics/save';
import { replaceDownloads, saveDownloads, updateDownloads, useDownloads } from '@/store/downloads';

import { createLine } from './line';

const line = createLine({
  load: (songs) => {
    const texts = songs.map((track) => ({ ...track, cover: artworkAt(track.artworkUrl, SAVED_COVER_PX) }));
    HolyPlayer.download(JSON.stringify(texts)).catch(() =>
      hear(songs.map(({ id }) => ({ id, status: 'failed' }))),
    );
  },
  cancel: (ids) => void HolyPlayer.cancelDownloads(ids),
});

/** Rows of a long list are written for a while. What the user does meanwhile is written after them. */
let rows: Promise<void> = Promise.resolve();
/** Songs whose files are being deleted. They may come again only when that is over. */
const deleting = new Set<string>();
let files: Promise<void> = Promise.resolve();
/** How many times the user has changed something. */
let changes = 0;

function write(work: () => Promise<void>): void {
  rows = rows
    .then(work)
    .catch(() => undefined)
    .then(() => refreshLibrary('downloads'));
}

export function followDownloads(): void {
  HolyPlayer.addListener('onDownloads', ({ items }) => hear(items));
}

function hear(news: readonly DownloadInfo[]): void {
  const known = useDownloads.getState().items;
  const told = line.hear(news);
  const isAnyFinished = told.some(({ id, status }) => status === 'done' && known[id]?.status !== 'done');
  updateDownloads(told);
  if (!isAnyFinished) return;
  // The user's other devices want to have it too.
  refreshLibrary('downloads');
  void saveLyricsOfDownloads();
}

/** Compares the saved state with reality and continues what was interrupted. */
export async function refreshDownloads(): Promise<void> {
  let wanted: string[];
  let there: DownloadInfo[];
  let before: number;
  do {
    before = changes;
    await rows;
    wanted = await downloadedIds();
    there = await HolyPlayer.getDownloads();
  } while (before !== changes);

  const { items } = useDownloads.getState();
  const isWanted = new Set(wanted);
  const isThere = new Set(there.map(({ id }) => id));
  // The app was closed before it was their turn, or before all of the files had been deleted.
  const late = wanted.filter((id) => !isThere.has(id) && items[id]?.status === 'queued');
  const unwanted = there.filter(({ id }) => !isWanted.has(id)).map(({ id }) => id);
  replaceDownloads([
    ...there.filter(({ id }) => isWanted.has(id)),
    ...late.map((id) => ({ id, status: 'queued' as const })),
  ]);
  line.takeUp(there);
  if (unwanted.length > 0) void HolyPlayer.deleteDownloads(unwanted);
  if (late.length > 0) line.add((await savedTracks(late)).filter(({ id }) => isComing(id)));
  await saveLyricsOfDownloads();
}

const isComing = (id: string) => useDownloads.getState().items[id]?.status === 'queued';

export async function download(tracks: readonly Track[]): Promise<number> {
  const missing = () => {
    const { items } = useDownloads.getState();
    return tracks.filter(({ id, source }) => {
      if (source === 'local') return false;
      const status = items[id]?.status;
      return status === undefined || status === 'failed';
    });
  };
  if (missing().length === 0) return 0;
  await askForNotifications();
  const wanted = missing();
  changes++;
  updateDownloads(wanted.map(({ id }) => ({ id, status: 'queued', percent: 0 })));
  // Nobody else knows about the songs whose turn has not come.
  saveDownloads();
  write(() => rememberDownloads(wanted));
  const begin = () => line.add(wanted.filter(({ id }) => isComing(id)));
  if (wanted.some(({ id }) => deleting.has(id))) void files.then(begin);
  else begin();
  return wanted.length;
}

export async function removeDownloads(ids: string[]): Promise<void> {
  const { items } = useDownloads.getState();
  const finished = ids.filter((id) => items[id]?.status === 'done' || items[id]?.status === 'failed');
  changes++;
  updateDownloads(ids.map((id) => ({ id, status: 'removed' })));
  line.remove(ids);
  write(() => forgetDownloads(ids));
  if (finished.length > 0) {
    finished.forEach((id) => deleting.add(id));
    files = Promise.all([files, HolyPlayer.deleteDownloads(finished)])
      .catch(() => undefined)
      .then(() => finished.forEach((id) => deleting.delete(id)));
  }
  await rows;
}

/** Only for the progress of downloads; music controls are shown without this permission. */
async function askForNotifications(): Promise<void> {
  if (Platform.OS !== 'android' || Platform.Version < 33) return;
  await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
}
