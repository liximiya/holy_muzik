import type { Track } from '@/providers/types';

import type { RawLyrics } from './lrc';

type Source = (track: Track, signal?: AbortSignal) => Promise<RawLyrics | null>;

/** The first library usually answers sooner. If it is thinking, nobody waits for it any longer. */
const PATIENCE_MS = 2500;

const isTimed = (found: RawLyrics | null): boolean => found !== null && found.synced !== null;
/** There is nothing better to look for. */
const isEnough = (found: RawLyrics | null): boolean =>
  found !== null && (found.instrumental || (found.synced !== null && found.isSure === true));

/**
 * Words of a song from two libraries. The second one is asked only if the first one has no
 * timestamps that can be trusted, is down or slow; then whoever brings such ones first is right.
 * Throws if the first one has failed and the second one does not help.
 */
export async function findWords(
  track: Track,
  main: Source,
  spare: Source,
  signal?: AbortSignal,
): Promise<RawLyrics | null> {
  const first = main(track, signal);
  const quick = await Promise.race([
    first.catch(() => null),
    new Promise<null>((resolve) => setTimeout(resolve, PATIENCE_MS, null)),
  ]);
  if (isEnough(quick)) return quick;

  const asked = [first, spare(track, signal)] as const;
  const soon = new Promise<RawLyrics | null>((resolve) => {
    for (const answer of asked) {
      answer.then((found) => isEnough(found) && resolve(found)).catch(() => undefined);
    }
    // Doubtful timestamps are most often right all the same, so the second opinion is not waited for long.
    first.then((found) => isTimed(found) && setTimeout(resolve, PATIENCE_MS, found)).catch(() => undefined);
  });
  const any = Promise.allSettled(asked).then((answers) => {
    const found = answers.map((answer) => (answer.status === 'fulfilled' ? answer.value : null));
    const words = found.find(isEnough) ?? found.find(isTimed) ?? found.find((item) => item !== null);
    if (words) return words;
    if (answers[0].status === 'rejected') throw answers[0].reason;
    return null;
  });
  return Promise.race([soon, any]);
}
