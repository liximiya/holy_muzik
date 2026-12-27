import { wait } from '@/lib/wait';
import type { Track } from '@/providers/types';

import type { Text } from './fit';
import type { Library, RawLyrics } from './lrc';

export type Source = (track: Track, signal?: AbortSignal) => Promise<RawLyrics | null>;
/** In the order in which they are to be believed. */
export type Libraries = readonly (readonly [Library, Source])[];

/** If a library is thinking for longer, the next one is asked as well. */
const PATIENCE_MS = 2500;

/** Words with timestamps are the best ones, then plain words, then the news that there are none. */
function worth(words: RawLyrics | null): number {
  if (!words) return 0;
  return words.synced !== null ? 3 : words.plain !== null ? 2 : 1;
}

/**
 * Words of a song from the first library that has them with timestamps. The next one is asked only
 * if those before it have none, are down or slow. Throws if one of them is down and the others
 * have nothing.
 */
export async function findWords(
  track: Track,
  libraries: Libraries,
  signal?: AbortSignal,
): Promise<RawLyrics | null> {
  const found: (RawLyrics | null)[] = [];
  const best = () =>
    found.reduce<RawLyrics | null>((a, b) => (worth(b ?? null) > worth(a) ? (b ?? null) : a), null);
  const asked: Promise<void>[] = [];
  let failure: { reason: unknown } | undefined;

  let stop = () => {};
  const enough = new Promise<void>((resolve) => (stop = resolve));
  for (const [index, [library, ask]] of libraries.entries()) {
    asked.push(
      ask(track, signal).then(
        (words) => {
          found[index] = words && { ...words, library };
          if (words && (words.synced !== null || words.instrumental)) stop();
        },
        (reason: unknown) => {
          failure ??= { reason };
        },
      ),
    );
    const everybody = Promise.all(asked);
    const isLast = index === libraries.length - 1;
    await Promise.race(isLast ? [enough, everybody] : [enough, everybody, wait(PATIENCE_MS)]);
    const words = best();
    if (words && (words.synced !== null || words.instrumental)) return words;
  }
  const words = best();
  if (!words && failure) throw failure.reason;
  return words;
}

/**
 * Everything with timestamps that the libraries have, except for the one that has been asked already.
 * Null if none of them answers.
 */
export async function findTexts(
  track: Track,
  libraries: Libraries,
  except: Library | undefined,
): Promise<Text[] | null> {
  const others = libraries.filter(([library]) => library !== except);
  const answers = await Promise.allSettled(
    others.map(async ([library, ask]) => {
      const words = await ask(track);
      return textsOf(words && { ...words, library });
    }),
  );
  const texts = answers.flatMap((answer) => (answer.status === 'fulfilled' ? [answer.value] : []));
  return texts.length > 0 ? texts.flat() : null;
}

export function textsOf(words: RawLyrics | null): Text[] {
  if (!words || words.synced === null) return [];
  const { library = 'lrclib', synced, isStretched, others = [] } = words;
  return [{ synced, isStretched }, ...others].map((text) => ({ library, ...text }));
}
