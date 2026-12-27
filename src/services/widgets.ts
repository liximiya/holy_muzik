import HolyPlayer from 'holy-player';

import type { Track } from '@/providers/types';

import { linesOf, type RawLyrics } from './lyrics/lrc';

/** To the widgets. An empty list is news too: a song without words gets a larger cover. */
export function sendWords(track: Track, words: RawLyrics | null | undefined): Promise<void> {
  const lines = words ? linesOf(words).map(({ timeMs, text }) => [timeMs, text]) : [];
  return HolyPlayer.setLyrics(track.id, JSON.stringify(lines));
}
