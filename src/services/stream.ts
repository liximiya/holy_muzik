import { likedTracks, recentTracks, someKeptTracks } from '@/db/library';
import { pick } from '@/lib/random';
import { artistKey, mainArtist } from '@/providers/matching';
import type { Track } from '@/providers/types';

import { loadCollection } from './collections';
import { similarTracks } from './player/similar';
import { LOCAL_CHART } from './showcase';

/** The stream grows out of so many songs at once. */
const SEEDS = 3;

/** Takes one of each in turn: a, b, c, a, b, c… */
function inTurn<T>(...lists: readonly (readonly T[])[]): T[] {
  const longest = Math.max(...lists.map((list) => list.length));
  return Array.from({ length: longest }, (_, place) => lists.flatMap((list) => list[place] ?? [])).flat();
}

/**
 * Songs the stream grows out of: other ones every time, but always the user's own choice.
 * What the stream itself has played does not count, or it would drift away from the user.
 */
async function streamSeeds(): Promise<Track[]> {
  const [liked, chosen, kept] = await Promise.all([
    likedTracks(100),
    recentTracks(60, 'chosen'),
    someKeptTracks(60),
  ]);
  const own = inTurn(liked, chosen, kept);
  const byArtist = new Map(pick(own, SEEDS * 6).map((track) => [artistKey(mainArtist(track.artist)), track]));
  return [...byArtist.values()].slice(0, SEEDS);
}

/**
 * For somebody new: what everybody listens to now, and something near the songs
 * from there that were not switched off.
 */
async function firstTracks(avoid: readonly Track[]): Promise<Track[]> {
  const { tracks } = await loadCollection(LOCAL_CHART);
  const heard = new Set(avoid.map(({ id }) => id));
  const popular = pick(
    tracks.filter(({ id }) => !heard.has(id)),
    30,
  );
  const listened = await recentTracks(12, 'offered');
  if (listened.length < SEEDS) return popular;
  const near = await similarTracks(pick(listened, 2), [...avoid, ...popular]).catch(() => []);
  return near.length === 0 ? popular : inTurn(popular.slice(0, 15), near.slice(0, 15));
}

/** Music to the user's taste. */
export async function streamTracks(avoid: readonly Track[] = []): Promise<Track[]> {
  const seeds = await streamSeeds();
  if (seeds.length > 0) {
    const found = await similarTracks(seeds, avoid);
    if (found.length > 0) return found;
  }
  return firstTracks(avoid);
}
