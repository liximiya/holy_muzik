import { eq } from 'drizzle-orm';

import { db } from '@/db/client';
import { lyrics } from '@/db/schema';
import { queryClient } from '@/lib/queryClient';
import type { Track } from '@/providers/types';
import { sendWords } from '@/services/widgets';

import { changeWords, lyricsQuery, soundLength } from '.';

/** The words of a song are out of time: from now on they come later by `shiftMs`, or sooner if it is below zero. */
export async function moveWords(track: Track, shiftMs: number): Promise<void> {
  changeWords(track, (words) => ({ ...words, shiftMs }));
  await db.update(lyrics).set({ shiftMs }).where(eq(lyrics.trackId, track.id));
  await sendWords(track, queryClient.getQueryData(lyricsQuery(track, soundLength(track)).queryKey));
}
