import { artistKey, isSameSong, similarity, songName, splitArtists, versionsOf } from '@/providers/matching';
import type { Track } from '@/providers/types';

import { parseLrc, moveLrc, type RawLyrics } from './lrc';
import { agree, isSingable, timingOf, type Timing } from './timing';

/** Timestamps of another edit would drift away from the music. */
export const IN_SYNC_MS = 3_500;

export interface Song extends Pick<Track, 'title' | 'artist' | 'durationMs'> {
  /** Everybody who sings: a library may name only one of them, and not the first one. */
  artists?: string[];
  /** "slowed", "live" and so on: seldom a part of the clean title. */
  versions?: readonly string[];
}

export interface Candidate extends RawLyrics {
  title: string;
  artist: string;
  durationMs: number;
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
  const by = (artist: string) => ({ artist: mainArtist(artist), artists: splitArtists(artist) });
  const main = { ...track, title, ...by(track.artist), versions: versionsOf(track.title) };
  const dash = title.match(/^(.+?)\s*[-–—]\s+(.+)$/);
  return dash?.[1] && dash[2] ? [{ ...main, title: dash[2], ...by(dash[1]) }, main] : [main];
}

function mainArtist(artist: string): string {
  return artist.split(/,|&|\sи\s|\bfeat\.?|\bft\.?/i)[0]?.trim() || artist;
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

/** Of several texts the one is right with which most of the others agree. After it come those that disagree. */
function vote(texts: readonly Timed[], lengthMs: number): Timed[] {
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

  return groups
    .sort((a, b) => b.weight - a.weight)
    .flatMap(({ members }) => {
      const copies = (text: Timed) => members.filter(({ synced }) => synced === text.synced).length;
      return members
        .filter(({ gap }) => gap <= IN_SYNC_MS)
        .sort((a, b) => b.weight - a.weight || copies(b) - copies(a) || a.gap - b.gap)
        .slice(0, 1);
    });
}

/** Nobody slows a song down or speeds it up more than that. */
const SPEEDS: Record<string, (ratio: number) => boolean> = {
  slowed: (ratio) => ratio > 1.03 && ratio < 1.6,
  sped: (ratio) => ratio < 0.97 && ratio > 0.6,
};

/** Libraries round lengths up and down, so of the most usual ones the mean is closer to the truth than any. */
function usualLength(lengths: readonly number[]): number {
  let usual: number[] = [];
  for (const one of lengths) {
    const near = lengths.filter((other) => Math.abs(other - one) <= 1050);
    if (near.length > usual.length) usual = near;
  }
  return usual.reduce((sum, length) => sum + length, 0) / usual.length;
}

/** Recordings of the wanted song, and how well the words of each of them would fit. */
function measured<T extends Song>(song: Song, items: readonly T[]) {
  const name = songName(song.title);
  const artists = song.artists ?? [song.artist];
  const versions = song.versions ?? versionsOf(song.title);
  const fitting = items
    .filter((item) => isSameSong(name, songName(item.title)) && isSameArtist(artists, item))
    .map((item) => ({ item, others: versionsOf(item.title) }));

  // The words of a slowed song come later by as much as it is longer than the original.
  const originals = fitting.filter(({ others }) => !others.some((version) => version in SPEEDS));
  const usual = usualLength(originals.flatMap(({ item }) => item.durationMs || []));
  const ratio = song.durationMs / usual;
  const isStretched = versions.some((version) => SPEEDS[version]?.(ratio));

  return fitting.map(({ item, others }) => {
    const isExact = songName(item.title) === name;
    const isOriginal = isStretched && originals.some((other) => other.item === item);
    const wanted = isOriginal ? usual : song.durationMs;
    const gap = wanted ? Math.abs(item.durationMs - wanted) : 0;
    const isAlike = isOriginal || others.join() === versions.join();
    const weight = closeness(gap) * (isExact ? 1 : 0.5) * (isAlike ? 1 : 0.5);
    return { ...item, gap, isExact, weight, ratio: isOriginal ? ratio : 1 };
  });
}

/** Where to look for the words first, if each text has to be asked for. */
export function closest<T extends Song>(song: Song, items: readonly T[]): T[] {
  return measured(song, items).sort((a, b) => b.weight - a.weight || a.gap - b.gap);
}

export function pick(song: Song, candidates: readonly Candidate[]): RawLyrics | null {
  const fitting = measured(song, candidates).map((item) => ({
    ...item,
    synced: item.synced && moveLrc(item.synced, item.ratio),
    isStretched: item.ratio !== 1,
  }));
  const [best, ...others] = vote(
    fitting.filter((item): item is typeof item & Timed => item.synced !== null),
    song.durationMs,
  );
  if (best) {
    const timed = ({ synced, isStretched }: Timed) => ({ synced, isStretched });
    return { ...timed(best), plain: best.plain, instrumental: false, others: others.map(timed) };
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

function isSameArtist(wanted: readonly string[], { artist, title }: Pick<Candidate, 'artist' | 'title'>) {
  const others = splitArtists(artist).map(artistKey);
  return wanted.map(artistKey).some((key) => {
    if (` ${artistKey(title)} `.includes(` ${key} `)) return true;
    return others.some((other) => similarity(key, other) >= 0.7);
  });
}
