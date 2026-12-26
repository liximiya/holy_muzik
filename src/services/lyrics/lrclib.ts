import { getJson } from '@/lib/http';
import { at, list, num, str } from '@/lib/json';
import {
  artistKey,
  isSameSong,
  namesInside,
  similarity,
  songName,
  splitArtists,
  versionsOf,
} from '@/providers/matching';
import { ProviderError, type Track } from '@/providers/types';

import { parseLrc, stretchLrc, type RawLyrics } from './lrc';
import { agree, isSingable, timingOf, type Timing } from './timing';

const API = 'https://lrclib.net/api/search';
/** LRCLIB asks clients to introduce themselves. */
const HEADERS = { 'User-Agent': 'Holy/0.2 (open-source Android music player)' };
/** Timestamps of another edit would drift away from the music. */
export const IN_SYNC_MS = 3_500;

export type Song = Pick<Track, 'title' | 'artist' | 'durationMs'>;

interface Candidate extends RawLyrics {
  title: string;
  artist: string;
  durationMs: number;
}

/** Finds lyrics for a track; `null` means LRCLIB does not have them. */
export async function fetchLyrics(track: Song, signal?: AbortSignal): Promise<RawLyrics | null> {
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

/**
 * What the track may really be called. Uploads are often named "Artist - Title",
 * with the uploader as the artist; services add "feat.", "(Official Video)" and so on.
 */
export function readings(track: Song): Song[] {
  const clean = track.title
    .replace(/\s*[([{][^)\]}]*[)\]}]/g, '')
    .replace(/\s+(feat\.?|ft\.?|prod\.?)\s.*$/i, '')
    .trim();
  const title = clean || track.title;
  const main = { ...track, title, artist: mainArtist(track.artist) };
  const dash = title.match(/^(.+?)\s*[-–—]\s+(.+)$/);
  return dash?.[1] && dash[2] ? [{ ...track, title: dash[2], artist: mainArtist(dash[1]) }, main] : [main];
}

function mainArtist(artist: string): string {
  return artist.split(/,|&|\sи\s|\bfeat\.?|\bft\.?/i)[0]?.trim() || artist;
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

/** Words of the wanted song with timestamps, and how well they fit. */
interface Timed extends Candidate {
  synced: string;
  /** How much the lengths differ. */
  gap: number;
  /** How much the opinion of whoever has added them is worth. */
  weight: number;
}

/** Texts that would light up together. The closest one by its length comes first. */
interface Group {
  timing: Timing;
  members: Timed[];
  weight: number;
}

/** Lengths are often rounded, so a second means nothing. Two or three mean a longer silence somewhere. */
function closeness(gap: number): number {
  if (gap <= 1050) return 1;
  return gap > IN_SYNC_MS ? 0.01 : Math.max(0.1, Math.exp(-(((gap - 1000) / 800) ** 2)));
}

const heaviest = (groups: readonly Group[]) =>
  groups.reduce<Group | undefined>(
    (best, group) => (best && best.weight >= group.weight ? best : group),
    undefined,
  );

/** Of several texts the one is right with which most of the others agree. */
function vote(texts: readonly Timed[], lengthMs: number): { chosen: Timed; isSure: boolean } | null {
  const groups: Group[] = [];
  const known = new Map<string, Group | null>();
  for (const text of [...texts].sort((a, b) => a.gap - b.gap)) {
    let group = known.get(text.synced);
    if (group === undefined) {
      const lines = parseLrc(text.synced);
      const timing = timingOf(lines);
      group = isSingable(lines, lengthMs)
        ? (groups.find((other) => agree(other.timing, timing)) ?? { timing, members: [], weight: 0 })
        : null;
      known.set(text.synced, group);
      if (group && group.members.length === 0) groups.push(group);
    }
    if (!group) continue;
    group.members.push(text);
    group.weight += text.weight;
  }

  const inSync = groups.filter(({ members: [closest] }) => closest && closest.gap <= IN_SYNC_MS);
  const best = heaviest(inSync);
  if (!best) return null;
  const rival = heaviest(inSync.filter(({ timing }) => agree(best.timing, timing) === false));
  const copies = (text: Timed) => best.members.filter(({ synced }) => synced === text.synced).length;
  const [chosen] = best.members
    .filter(({ gap }) => gap <= IN_SYNC_MS)
    .sort((a, b) => b.weight - a.weight || copies(b) - copies(a) || a.gap - b.gap);
  if (!chosen) return null;
  const isSure = chosen.gap <= 1500 && best.weight >= 1.5 && best.weight >= (rival?.weight ?? 0) * 2;
  return { chosen, isSure };
}

export function pick(song: Song, candidates: readonly Candidate[]): RawLyrics | null {
  const name = songName(song.title);
  const versions = versionsOf(song.title);
  const speed = versions.find((version) => version === 'slowed' || version === 'sped');
  const fitting = candidates
    .filter((item) => isSameSong(name, songName(item.title)) && isSameArtist(song.artist, item))
    .map((item) => {
      const isExact = songName(item.title) === name;
      const others = versionsOf(item.title);
      // The words of a slowed song come later by as much as the song is longer.
      const ratio = item.durationMs ? song.durationMs / item.durationMs : 1;
      const isStretched =
        speed !== undefined &&
        !others.includes(speed) &&
        (speed === 'slowed' ? ratio > 1.03 && ratio < 1.6 : ratio < 0.97 && ratio > 0.6);
      const gap = isStretched || !song.durationMs ? 0 : Math.abs(item.durationMs - song.durationMs);
      const isAlike = isStretched || others.join() === versions.join();
      return {
        ...item,
        synced: item.synced && stretchLrc(item.synced, isStretched ? ratio : 1),
        gap,
        isExact,
        weight: closeness(gap) * (isExact ? 1 : 0.5) * (isAlike ? 1 : 0.5),
      };
    });

  const timed = vote(
    fitting.filter((item): item is typeof item & Timed => item.synced !== null),
    song.durationMs,
  );
  if (timed) {
    const { synced, plain } = timed.chosen;
    return { synced, plain, instrumental: false, isSure: timed.isSure };
  }
  const [words] = fitting.sort(
    (a, b) =>
      Number(b.isExact) - Number(a.isExact) ||
      Number(b.plain !== null) - Number(a.plain !== null) ||
      a.gap - b.gap,
  );
  if (!words || !(words.plain || words.instrumental)) return null;
  return { synced: null, plain: words.plain, instrumental: words.instrumental };
}

function isSameArtist(wanted: string, { artist, title }: Pick<Candidate, 'artist' | 'title'>): boolean {
  const key = artistKey(wanted);
  if (` ${artistKey(title)} `.includes(` ${key} `)) return true;
  return splitArtists(artist)
    .map(artistKey)
    .some((other) => similarity(key, other) >= 0.7);
}
