import type { DownloadInfo } from 'holy-player';

import type { Track } from '@/providers/types';

/**
 * So many songs the phone is given at a time. It writes down and counts every one of them, so with
 * thousands it would be busy for minutes, and for as long again after the user has changed their mind.
 */
const AT_ONCE = 12;
/** When only so many are left, it gets more. */
const FEW = 6;

interface Phone {
  load: (songs: Track[]) => void;
  cancel: (ids: string[]) => void;
}

/** The line of songs to be downloaded, in the order they were asked for. */
export function createLine({ load, cancel }: Phone) {
  /** The phone has not heard of these. */
  const waiting = new Map<string, Track>();
  /** The phone is busy with these. */
  const loading = new Set<string>();
  /** Cancelled, but the phone has not answered yet. */
  const leaving = new Set<string>();

  const goOn = () => {
    if (loading.size > FEW) return;
    const songs: Track[] = [];
    for (const [id, track] of waiting) {
      if (loading.size === AT_ONCE) break;
      waiting.delete(id);
      loading.add(id);
      songs.push(track);
    }
    if (songs.length > 0) load(songs);
  };

  return {
    add(songs: readonly Track[]): void {
      for (const track of songs) {
        leaving.delete(track.id);
        if (!loading.has(track.id)) waiting.set(track.id, track);
      }
      goOn();
    },

    remove(ids: readonly string[]): void {
      const begun: string[] = [];
      for (const id of ids) {
        waiting.delete(id);
        if (!loading.delete(id)) continue;
        leaving.add(id);
        begun.push(id);
      }
      if (begun.length > 0) cancel(begun);
      goOn();
    },

    /** News from the phone. Gives back what the screens should know: a cancelled song must not show up again. */
    hear(news: readonly DownloadInfo[]): DownloadInfo[] {
      const told = news.filter(({ id, status }) => status === 'removed' || !leaving.has(id));
      for (const { id, status } of news) {
        if (status === 'removed') leaving.delete(id);
        if (status === 'done' || status === 'failed' || status === 'removed') loading.delete(id);
      }
      goOn();
      return told;
    },

    /** What the phone was busy with when the app was closed. */
    takeUp(there: readonly DownloadInfo[]): void {
      for (const { id, status } of there) {
        if (status === 'queued' || status === 'active') loading.add(id);
      }
    },
  };
}
