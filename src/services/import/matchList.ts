import { bestMatches } from '@/providers/matching';
import { providerOf } from '@/providers/registry';
import type { SourceId, Track } from '@/providers/types';
import { isSourceEnabled } from '@/store/settings';

import type { TextEntry } from './textList';

/** Enough to be quick, not enough to look like an attack. */
const PARALLEL = 4;

/**
 * Catalogs know more songs than YouTube Music and are made for questions. A long list is divided
 * between two of them, and the one that does not know a song passes it on.
 */
const ORDERS: readonly (readonly SourceId[])[] = [
  ['yandex', 'deezer', 'youtube', 'apple'],
  ['deezer', 'yandex', 'youtube', 'apple'],
];

/** Looks up every song that is known only by its name. Calls `onProgress` after each one. */
export async function matchList(
  entries: readonly TextEntry[],
  onProgress: (done: number, found: number) => void,
  signal: AbortSignal,
): Promise<Track[]> {
  const results = new Array<Track | null>(entries.length).fill(null);
  let next = 0;
  let done = 0;
  let found = 0;
  const worker = async () => {
    while (next < entries.length && !signal.aborted) {
      const index = next++;
      const entry = entries[index];
      const track = entry
        ? (entry.track ?? (await find(entry, ORDERS[index % ORDERS.length] ?? [], signal)))
        : null;
      results[index] = track;
      done += 1;
      if (track) found += 1;
      onProgress(done, found);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return results.filter((track): track is Track => track !== null);
}

/** A song that is not there is better skipped than replaced with a wrong one. */
async function find(
  entry: TextEntry,
  order: readonly SourceId[],
  signal: AbortSignal,
): Promise<Track | null> {
  const query = `${entry.artist} ${entry.title}`.trim();
  let other: Track | undefined;
  for (const source of order) {
    if (!isSourceEnabled(source) || signal.aborted) continue;
    try {
      const tracks = await providerOf(source).searchTracks(query, { limit: 10, signal });
      const best = entry.artist ? bestMatches(entry, tracks)[0]?.track : tracks[0];
      if (best) return best;
      other ??= bestMatches({ ...entry, durationMs: 0 }, tracks)[0]?.track;
    } catch {
      // The next service may answer.
    }
  }
  // The file may have held another edit of the song.
  return other ?? null;
}
