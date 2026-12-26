import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { eq } from 'drizzle-orm';
import { useMemo } from 'react';

import { db, prepareDatabase } from '@/db/client';
import { downloadsWithoutLyrics } from '@/db/library';
import { lyrics } from '@/db/schema';
import { queryClient } from '@/lib/queryClient';
import { ProviderError, type Track } from '@/providers/types';
import { selectTrack, usePlayer, type PlayerStore } from '@/store/player';

import { findWords } from './find';
import { parseLrc, type LyricLine, type RawLyrics } from './lrc';
import { fetchLyrics } from './lrclib';
import { fetchFromYouTube } from './youtube';

const DAY_MS = 24 * 60 * 60_000;
/** Libraries of lyrics grow every day: if a song was not there, or had no timestamps, look again later. */
const LOOK_AGAIN_AFTER_MS = { nothing: DAY_MS, words: 7 * DAY_MS };
/** Recordings whose lengths differ by less are the same one. */
const SAME_LENGTH_MS = 1500;

/**
 * How long the sound of a song really is. It may come from another service, and there the recording
 * can be longer or shorter than the catalog says. Then other timestamps are needed.
 */
export function soundLength(track: Track, state: PlayerStore = usePlayer.getState()): number {
  const real = selectTrack(state)?.id === track.id ? state.durationMs : 0;
  return real > 0 && Math.abs(real - track.durationMs) > SAME_LENGTH_MS ? real : track.durationMs;
}

async function loadLyrics(track: Track, soundMs: number, signal: AbortSignal): Promise<RawLyrics | null> {
  await prepareDatabase();
  const [saved] = await db.select().from(lyrics).where(eq(lyrics.trackId, track.id));
  const isSameSound =
    saved !== undefined && saved.soundMs !== null && Math.abs(saved.soundMs - soundMs) <= SAME_LENGTH_MS;
  const isKept = saved && (saved.synced !== null || saved.instrumental);
  const patience = saved?.plain ? LOOK_AGAIN_AFTER_MS.words : LOOK_AGAIN_AFTER_MS.nothing;
  if (isSameSound && (isKept || Date.now() - saved.checkedAt < patience)) {
    return isKept || saved.plain ? saved : null;
  }
  let found: RawLyrics | null;
  try {
    found = await findWords({ ...track, durationMs: soundMs }, fetchLyrics, fetchFromYouTube, signal);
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
  };
  await db.insert(lyrics).values(row).onConflictDoUpdate({ target: lyrics.trackId, set: row });
  return row.synced || row.plain || row.instrumental ? row : null;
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

let isSaving = false;

/** Finds the lyrics of downloaded songs, so that they too are there without internet. */
export async function saveLyricsOfDownloads(): Promise<void> {
  if (isSaving) return;
  isSaving = true;
  try {
    const tried = new Set<string>();
    const left = async () => (await downloadsWithoutLyrics()).filter(({ id }) => !tried.has(id));
    // More songs may finish downloading meanwhile, hence the second look.
    for (let songs = await left(); songs.length > 0; songs = await left()) {
      for (const track of songs) {
        tried.add(track.id);
        // One at a time: LRCLIB is a free service.
        await queryClient.fetchQuery(lyricsQuery(track));
      }
    }
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    // No connection, or LRCLIB is down: the rest is left for the next start.
  } finally {
    isSaving = false;
  }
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
            lines: raw.synced ? parseLrc(raw.synced) : [],
            plain: raw.plain,
            isInstrumental: raw.instrumental,
          }
        : null,
    [raw],
  );
  return { lyrics: data, isLoading: query.isLoading, isError: query.isError, retry: query.refetch };
}
