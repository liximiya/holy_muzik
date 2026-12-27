import { getJson } from '@/lib/http';
import { at, list, num, str } from '@/lib/json';

import { closest, pick, readings, type Song } from './choose';
import type { RawLyrics } from './lrc';

const API = 'https://music.163.com/api';
/** Each text is a request of its own. */
const TEXTS = 3;
/** It is far away, and nobody should wait for it for long. */
const TIMEOUT_MS = 5000;

interface Found extends Song {
  id: number;
}

/** A large library of a Chinese service. It has many songs that nobody has added to the open one yet. */
export async function fetchFromNetEase(track: Song, signal?: AbortSignal): Promise<RawLyrics | null> {
  for (const song of readings(track)) {
    const songs = closest(song, await search(`${song.artist} ${song.title}`, signal)).slice(0, TEXTS);
    const texts = await Promise.all(
      songs.map(async (item) => ({ ...item, ...(await textOf(item, signal)), instrumental: false })),
    );
    const found = pick(song, texts);
    if (found) return found;
  }
  return null;
}

async function search(query: string, signal?: AbortSignal): Promise<Found[]> {
  const url = `${API}/search/get?type=1&limit=10&s=${encodeURIComponent(query)}`;
  const json = await getJson('lyrics', url, { signal, timeoutMs: TIMEOUT_MS });
  return list(at(json, 'result', 'songs')).flatMap((song) => {
    const id = num(at(song, 'id'));
    const title = str(at(song, 'name'));
    if (!id || !title) return [];
    const artists = list(at(song, 'artists')).flatMap((artist) => str(at(artist, 'name')) ?? []);
    return [{ id, title, artist: artists.join(', '), durationMs: num(at(song, 'duration')) ?? 0 }];
  });
}

async function textOf({ id }: Found, signal?: AbortSignal): Promise<Pick<RawLyrics, 'synced' | 'plain'>> {
  const json = await getJson('lyrics', `${API}/song/lyric?id=${id}&lv=1`, { signal, timeoutMs: TIMEOUT_MS });
  const synced = withoutCredits(str(at(json, 'lrc', 'lyric')) ?? '');
  const plain = synced.replace(/\[[\d:.]*\]\s*/g, '').trim();
  return { synced: plain ? synced : null, plain: plain || null };
}

const TIME = /^\s*(?:\[[^\]]*\]\s*)+/;
const CHINESE = /[\u3400-\u9fff]/;
const CREDIT =
  /^(?:[\u3400-\u9fff\s/&]{1,16}|[\w\s/&]{0,24}\b(?:by|producer|engineer|vocals?|guitars?|lyrics|music))\s*[:：]/i;

/** Its texts begin with those who have written the song, as if it were sung. */
export function withoutCredits(text: string): string {
  const rows = text.split(/\r?\n/).filter((row) => TIME.test(row));
  const words = rows.map((row) => row.replace(TIME, ''));
  const isChinese = words.filter((row) => CHINESE.test(row)).length > words.length / 3;
  return rows
    .filter((_, index) => {
      const row = words[index]!;
      return !CREDIT.test(row) && (isChinese || !CHINESE.test(row));
    })
    .join('\n');
}
