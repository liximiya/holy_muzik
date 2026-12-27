import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { eq } from 'drizzle-orm';
import { useMemo } from 'react';

import { db, prepareDatabase } from '@/db/client';
import { lyrics, matches } from '@/db/schema';
import { queryClient } from '@/lib/queryClient';
import { ProviderError, type Track } from '@/providers/types';
import { selectTrack, usePlayer, type PlayerStore } from '@/store/player';

import { findWords } from './find';
import { linesOf, type LyricLine, type RawLyrics } from './lrc';
import { LIBRARIES } from './libraries';

const DAY_MS = 24 * 60 * 60_000;
/** Libraries of lyrics grow every day: if a song was not there, or had no timestamps, look again later. */
const LOOK_AGAIN_AFTER_MS = { nothing: DAY_MS, words: 7 * DAY_MS };
/** Recordings whose lengths differ by less are the same one. */
const SAME_LENGTH_MS = 1500;

export const isSameLength = (a: number, b: number) => Math.abs(a - b) <= SAME_LENGTH_MS;

/** The catalog is more exact about the recording that it knows. */
const lengthOf = (track: Track, realMs: number) =>
  realMs > 0 && !isSameLength(realMs, track.durationMs) ? realMs : track.durationMs;

/**
 * How long the sound of a song really is. It may come from another service, and there the recording
 * can be longer or shorter than the catalog says. Then other timestamps are needed.
 */
export function soundLength(track: Track, state: PlayerStore = usePlayer.getState()): number {
  return lengthOf(track, selectTrack(state)?.id === track.id ? state.durationMs : 0);
}

/** The same before the song plays: its recording may have been found already, or it has played once. */
async function expectedLength(track: Track, savedMs: number | null | undefined): Promise<number> {
  const [found] = await db.select().from(matches).where(eq(matches.trackId, track.id));
  const recording = found && (JSON.parse(found.match) as Track);
  return lengthOf(track, recording?.durationMs || savedMs || 0);
}

async function loadLyrics(track: Track, lengthMs: number, signal: AbortSignal): Promise<RawLyrics | null> {
  await prepareDatabase();
  const [saved] = await db.select().from(lyrics).where(eq(lyrics.trackId, track.id));
  // The length from the catalog means that the player has not told another one, or not yet.
  const soundMs = lengthMs === track.durationMs ? await expectedLength(track, saved?.soundMs) : lengthMs;
  const isSameSound = saved !== undefined && saved.soundMs !== null && isSameLength(saved.soundMs, soundMs);
  const isKept = saved && (saved.synced !== null || saved.instrumental);
  const patience = saved?.plain ? LOOK_AGAIN_AFTER_MS.words : LOOK_AGAIN_AFTER_MS.nothing;
  if (isSameSound && (isKept || Date.now() - saved.checkedAt < patience)) {
    return isKept || saved.plain ? saved : null;
  }
  let found: RawLyrics | null;
  try {
    found = await findWords({ ...track, durationMs: soundMs }, LIBRARIES, signal);
  } catch (error) {
    if ((isKept || saved?.plain) && error instanceof ProviderError) return saved;
    throw error;
  }
  const row = {
    trackId: track.id,
    synced: found?.synced ?? null,
    plain: found?.plain ?? saved?.plain ?? null,
    instrumental: found?.instrumental ?? false,
    checkedAt: Date.now(),
    soundMs,
    shiftMs: 0,
    isHeard: false,
  };
  await db.insert(lyrics).values(row).onConflictDoUpdate({ target: lyrics.trackId, set: row });
  if (!row.synced && !row.plain && !row.instrumental) return null;
  return { ...row, library: found?.library, others: found?.others };
}

export function lyricsQuery(track: Track | undefined, soundMs = track?.durationMs ?? 0) {
  return queryOptions({
    queryKey: ['lyrics', track?.id, soundMs],
    queryFn: track ? ({ signal }) => loadLyrics(track, soundMs, signal) : skipToken,
    staleTime: Infinity,
    // While better ones for the real length of the sound are looked for, those that are there stay.
    placeholderData: (before, query) => (query?.queryKey[1] === track?.id ? before : undefined),
  });
}

/** Changes the words wherever they are kept: they may have been asked for before the length was known. */
export function changeWords(track: Track, change: (words: RawLyrics) => RawLyrics): void {
  queryClient.setQueriesData<RawLyrics | null>(
    { queryKey: ['lyrics', track.id] },
    (words) => words && change(words),
  );
}

export interface Lyrics {
  /** Lines with timestamps; empty if there are none. */
  lines: LyricLine[];
  plain: string | null;
  isInstrumental: boolean;
}

export function useLyrics(track: Track | undefined) {
  const soundMs = usePlayer((state) => (track ? soundLength(track, state) : 0));
  const query = useQuery(lyricsQuery(track, soundMs));
  const raw = query.data;
  const data = useMemo<Lyrics | null>(
    () =>
      raw
        ? {
            lines: linesOf(raw),
            plain: raw.plain,
            isInstrumental: raw.instrumental,
          }
        : null,
    [raw],
  );
  return {
    lyrics: data,
    shiftMs: raw?.shiftMs ?? 0,
    isLoading: query.isLoading,
    error: query.error,
    retry: query.refetch,
  };
}
