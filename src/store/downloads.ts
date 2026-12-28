import type { DownloadInfo } from 'holy-player';
import { create } from 'zustand';

import { wait } from '@/lib/wait';
import { isReceived, type Track } from '@/providers/types';

import { readJson, writeJson } from './storage';

export type DownloadItem = Omit<DownloadInfo, 'id'>;

const SAVED = 'downloads';
const SAVE_AFTER_MS = 2000;

/**
 * State of every download by track id. The last known state is saved: badges in lists
 * are right from the first frame, without waking the native player up.
 */
export const useDownloads = create<{ items: Record<string, DownloadItem> }>()(() => ({
  items: readJson<Record<string, DownloadItem>>(SAVED) ?? {},
}));

export function updateDownloads(changes: readonly DownloadInfo[]): void {
  const items = { ...useDownloads.getState().items };
  let isWorthSaving = false;
  for (const { id, ...info } of changes) {
    if (items[id]?.status !== info.status) isWorthSaving = true;
    if (info.status === 'removed') delete items[id];
    else items[id] = info;
  }
  useDownloads.setState({ items });
  if (isWorthSaving) void saveSoon();
}

export function saveDownloads(): void {
  writeJson(SAVED, useDownloads.getState().items);
}

let isSaving = false;

/** There may be thousands of them, and every few seconds one more is finished. */
async function saveSoon(): Promise<void> {
  if (isSaving) return;
  isSaving = true;
  await wait(SAVE_AFTER_MS);
  isSaving = false;
  saveDownloads();
}

export function replaceDownloads(all: readonly DownloadInfo[]): void {
  useDownloads.setState({ items: Object.fromEntries(all.map(({ id, ...info }) => [id, info])) });
  saveDownloads();
}

/** The cover kept next to a downloaded song, for the time without the internet. */
export function useSavedCover(trackId: string | undefined): string | null | undefined {
  return useDownloads((state) => (trackId ? state.items[trackId]?.cover : undefined));
}

export function useDownloadStatus(trackId: string): DownloadInfo['status'] | undefined {
  return useDownloads((state) => state.items[trackId]?.status);
}

/** Whether a song plays without a connection. */
export const isAtHand = (track: Pick<Track, 'id' | 'source' | 'sourceId'>): boolean =>
  (track.source === 'local' && !isReceived(track)) ||
  useDownloads.getState().items[track.id]?.status === 'done';

/** What a download button shows. */
export function stageOf(item: DownloadItem | undefined): 'none' | 'coming' | 'done' {
  if (item?.status === 'done') return 'done';
  return item?.status === 'queued' || item?.status === 'active' ? 'coming' : 'none';
}

/** The same for a whole list: how much of it is on the phone. Files of the phone do not count. */
export function progressOf(items: Readonly<Record<string, DownloadItem>>, tracks: readonly Track[]) {
  let all = 0;
  let have = 0;
  let isComing = false;
  for (const { id, source } of tracks) {
    if (source === 'local') continue;
    all++;
    const item = items[id];
    const stage = stageOf(item);
    if (stage === 'done') have++;
    if (stage === 'coming') {
      isComing = true;
      have += (item?.percent ?? 0) / 100;
    }
  }
  const stage = isComing ? 'coming' : all > 0 && have === all ? 'done' : 'none';
  return { stage, part: all > 0 ? have / all : 0 } as const;
}
