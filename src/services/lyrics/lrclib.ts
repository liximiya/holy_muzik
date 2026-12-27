import { getJson } from '@/lib/http';
import { at, list, num, str } from '@/lib/json';
import { namesInside, songName } from '@/providers/matching';
import { ProviderError } from '@/providers/types';

import { pick, readings, type Candidate, type Song } from './choose';
import type { RawLyrics } from './lrc';

const API = 'https://lrclib.net/api/search';
/** LRCLIB asks clients to introduce themselves. */
const HEADERS = { 'User-Agent': 'Holy/0.2 (open-source Android music player)' };

/** Finds lyrics for a track; `null` means LRCLIB does not have them. */
export async function fetchFromLrclib(track: Song, signal?: AbortSignal): Promise<RawLyrics | null> {
  let words: RawLyrics | null = null;
  const songs = readings(track);
  for (const [song, query] of [
    ...songs.map((song) => [song, { q: `${song.artist} ${song.title}` }] as const),
    // The artist may be written in another alphabet there: LUNA is "Луна".
    ...songs.slice(0, 1).map((song) => [song, { track_name: song.title }] as const),
  ]) {
    const found = pick(song, await search(query, signal));
    if (found?.synced || found?.instrumental) return found;
    words ??= found;
  }
  return words ?? fetchOriginalWords(track, signal);
}

/** The words of the song a mash-up was made of. Its timestamps would be of no use. */
async function fetchOriginalWords(track: Song, signal?: AbortSignal): Promise<RawLyrics | null> {
  const names = namesInside(track.title).filter((name) => songName(name) !== songName(track.title));
  for (const title of names.slice(0, 3)) {
    const rows = await search({ track_name: title }, signal);
    const plain = rows.find((row) => row.plain !== null && songName(row.title) === songName(title))?.plain;
    if (plain) return { synced: null, plain, instrumental: false };
  }
  return null;
}

async function search(params: Record<string, string>, signal?: AbortSignal): Promise<Candidate[]> {
  const query = Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
  for (let attempt = 1; ; attempt++) {
    try {
      const json = await getJson('lyrics', `${API}?${query}`, { signal, headers: HEADERS, timeoutMs: 8000 });
      return list(json).flatMap(parse);
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      if (error.status === 404 || error.status === 400) return [];
      // A free service under heavy load: it often answers the second time. At once and without
      // a pause, since timers stand still while the app is hidden, and the widget needs words then.
      // If it asks not to come so often, it is left alone.
      if (attempt === 2 || error.status === 429) throw error;
    }
  }
}

function parse(json: unknown): Candidate[] {
  const title = str(at(json, 'trackName'));
  const artist = str(at(json, 'artistName'));
  if (!title || !artist) return [];
  return [
    {
      title,
      artist,
      durationMs: (num(at(json, 'duration')) ?? 0) * 1000,
      synced: str(at(json, 'syncedLyrics')) ?? null,
      plain: str(at(json, 'plainLyrics')) ?? null,
      instrumental: at(json, 'instrumental') === true,
    },
  ];
}
