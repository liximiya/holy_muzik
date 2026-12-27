import { queryClient } from '@/lib/queryClient';
import { wait } from '@/lib/wait';
import type { Track } from '@/providers/types';
import { sendWords } from '@/services/widgets';
import { selectTrack, usePlayer } from '@/store/player';

import { lyricsQuery, soundLength } from '.';
import { hearWords } from './hear';
import type { RawLyrics } from './lrc';

/** When to see whether enough of the song has been loaded: so many seconds after the last time. */
const LOOKS_S = [1.5, 3, 6, 12, 24, 48, 96];

/**
 * Looks after the words of the song that is playing: gives them to the widgets on the home screen
 * and moves them to the voice. Then the next song has its turn, so its words are right from the
 * very beginning.
 */
export function followLyrics(): void {
  let latest: string | undefined;
  usePlayer.subscribe((state) => {
    const track = selectTrack(state);
    // Only when the player itself has reached the song, or the widgets would ignore its words.
    if (!track || !state.isPlaying) return;
    const soundMs = soundLength(track, state);
    const now = `${track.id} ${soundMs}`;
    if (now === latest) return;
    latest = now;
    void follow(track, soundMs, () => now === latest);
  });
}

async function follow(track: Track, soundMs: number, isPlaying: () => boolean): Promise<void> {
  const words = await queryClient.fetchQuery(lyricsQuery(track, soundMs)).catch(() => null);
  if (isPlaying()) await sendWords(track, words).catch(() => undefined);
  await listen(
    () => [track, soundMs],
    isPlaying,
    (moved) => sendWords(track, moved),
  );
  await listen(() => {
    const { queue, index } = usePlayer.getState();
    const next = queue[index + 1];
    return next && [next, next.durationMs];
  }, isPlaying);
}

async function listen(
  song: () => [track: Track, soundMs: number] | undefined,
  isPlaying: () => boolean,
  onMoved?: (words: RawLyrics) => Promise<void>,
): Promise<void> {
  for (const seconds of LOOKS_S) {
    await wait(seconds * 1000);
    const wanted = isPlaying() ? song() : undefined;
    if (!wanted) return;
    const heard = await hearWords(...wanted).catch(() => null);
    if (heard?.moved && isPlaying()) await onMoved?.(heard.moved).catch(() => undefined);
    if (!heard || heard.isDone) return;
  }
}
