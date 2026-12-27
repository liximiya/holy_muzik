import { youtube } from '@/providers/registry';
import type { Track } from '@/providers/types';
import { findOnYouTube } from '@/services/player/resolver';
import { isSourceEnabled } from '@/store/settings';

import { IN_SYNC_MS } from './choose';
import { parseLrc, toLrc, type RawLyrics } from './lrc';
import { isSingable } from './timing';

/**
 * YouTube Music knows the words of most songs in its catalog, often with timestamps. They are
 * made for one certain recording, so they are right if it is as long as the one that plays.
 */
export async function fetchFromYouTube(track: Track, signal?: AbortSignal): Promise<RawLyrics | null> {
  if (!isSourceEnabled('youtube')) return null;
  const song = await findOnYouTube(track, signal);
  const words = song && (await youtube.getWords(song.sourceId, signal));
  if (!words) return null;
  const synced = toLrc(words.lines);
  const gap = song.durationMs && track.durationMs ? Math.abs(song.durationMs - track.durationMs) : 0;
  const isInSync = synced !== null && gap <= IN_SYNC_MS && isSingable(parseLrc(synced), track.durationMs);
  const plain = words.plain ?? (words.lines.map(({ text }) => text).join('\n') || null);
  return { synced: isInSync ? synced : null, isStretched: false, plain, instrumental: false };
}
