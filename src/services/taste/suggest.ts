import { tasteOf } from '@/db/library';
import { draw, luckOf } from '@/lib/random';
import { artistKey, isSameSong, mainArtist, songName } from '@/providers/matching';
import type { Track } from '@/providers/types';
import { loadCollection } from '@/services/collections';
import { LOCAL_CHART } from '@/services/showcase';
import { isSourceEnabled } from '@/store/settings';

import { hitsOf, kinOfArtist, radioOf, radiosSince } from './advice';
import {
  apart,
  pickBest,
  songsNear,
  strangersNear,
  weave,
  type Found,
  type Hits,
  type Kin,
  type Known,
  type Loved,
} from './engine';
import { keyOf, readNames, welcomeTo } from './known';
import { loadPool } from './pool';
import { refusals } from './portrait';

/**
 * Songs that go well with a list: with a playlist of the user, or with what has just been playing.
 * The same guesswork as for the whole library, only that here the list alone says what is liked.
 */

/** So much is asked at first, for an answer in a few seconds, and so much more every next time. */
const AT_FIRST = { radios: 3, artists: 5, hits: 4 };
const EACH_TIME = { radios: 2, artists: 3, hits: 4 };
const RADIO_DAYS = 21;
const SUGGESTED = 24;
/** Such a part of them is by artists who are already in the list. */
const SAME_ARTISTS = 0.3;
const MOST_ARTISTS = 40;

/** Everything about the list itself: it knows its songs and nobody else. */
async function knownIn(list: readonly Track[], avoid: readonly Track[]): Promise<Known> {
  await readNames([...list, ...avoid]);
  const names = new Set<string>();
  const byArtist = new Map<string, string[]>();
  for (const { artist, title } of [...list, ...avoid]) {
    const name = songName(title);
    const key = keyOf(artist);
    names.add(name);
    byArtist.set(key, [...(byArtist.get(key) ?? []), name]);
  }
  const artists = new Set(list.map(({ artist }) => keyOf(artist)));
  const [taste, never] = await Promise.all([tasteOf(), refusals()]);
  return {
    // Somebody else's version of a song from the list would sound like the same song.
    hasSong: (artist, name) =>
      names.has(name) || (byArtist.get(artist)?.some((other) => isSameSong(other, name)) ?? false),
    hasArtist: (artist) => artists.has(artist),
    welcome: welcomeTo(never, taste),
  };
}

function lovedIn(list: readonly Track[]): Loved[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const { artist } of list) {
    const name = mainArtist(artist);
    const key = artistKey(name);
    if (key) counts.set(key, { name, count: (counts.get(key)?.count ?? 0) + 1 });
  }
  return [...counts]
    .map(([key, { name, count }]) => ({ key, name, weight: Math.sqrt(count) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, MOST_ARTISTS);
}

/**
 * The best guesses first, each by another artist. `round` tells how many times the user has already
 * asked for others: every time a little more is found out about the list.
 */
export async function songsFor(
  list: readonly Track[],
  round = 0,
  avoid: readonly Track[] = [],
): Promise<Track[]> {
  if (list.length === 0) return forNobody(avoid);
  const plenty = (what: keyof typeof AT_FIRST) => AT_FIRST[what] + EACH_TIME[what] * round;
  const known = await knownIn(list, avoid);
  const loved = lovedIn(list);
  const [nearby, kinOf] = await Promise.all([
    radiosFor(list, plenty('radios')),
    kinFor(loved, plenty('artists')),
  ]);
  const circles = [{ artists: loved, weight: 1 }];
  const strangers = strangersNear(circles, kinOf, known.hasArtist);
  const hits: Hits[] = [];
  for (const of of strangers.filter(({ kin }) => isSourceEnabled(kin.source)).slice(0, plenty('hits'))) {
    hits.push({ of, tracks: await hitsOf(of.kin).catch(() => []) });
  }
  await readNames([...nearby, ...hits].flatMap(({ tracks }) => tracks));
  return compose(songsNear(nearby, hits, strangers, known));
}

function compose(found: readonly Found[]): Track[] {
  const taken = new Map<string, number>();
  const once = () => 1;
  const same = pickBest(
    found.filter(({ isNewArtist }) => !isNewArtist),
    Math.round(SUGGESTED * SAME_ARTISTS),
    once,
    taken,
  );
  const others = pickBest(
    found.filter(({ isNewArtist }) => isNewArtist),
    SUGGESTED - same.length,
    once,
    taken,
  );
  return weave([others, same]).map(({ track }) => track);
}

/** What is played after some songs of the list. Songs that have been asked about before cost nothing. */
async function radiosFor(list: readonly Track[], count: number) {
  const inList = new Map(list.map((track) => [track.id, track]));
  const answered = (await radiosSince(RADIO_DAYS)).filter(
    ({ seed, tracks }) => inList.has(seed.id) && tracks.length > 0,
  );
  const asked = new Set(answered.map(({ seed }) => seed.id));
  // The same songs every time, or the list of guesses would change with each look at it.
  const random = luckOf(
    list
      .map(({ id }) => id)
      .slice(0, 5)
      .join(),
  );
  const others = draw(
    list.filter(({ id }) => !asked.has(id)),
    list.length,
    () => 1,
    random,
  );
  let failure: unknown;
  for (const seed of apart(others, ({ artist }) => keyOf(artist), count).slice(0, count + 2)) {
    if (answered.length >= count) break;
    try {
      const radio = await radioOf(seed, failure === undefined);
      if (radio.tracks.length > 0) answered.push(radio);
    } catch (error) {
      failure = error;
    }
  }
  if (answered.length === 0 && failure !== undefined) throw failure;
  return answered.map(({ tracks }) => ({ weight: 1, circle: 0, tracks }));
}

/** Who is like the artists of the list. Without an answer the radios alone are enough. */
async function kinFor(loved: readonly Loved[], count: number): Promise<Map<string, Kin[]>> {
  const kinOf = new Map<string, Kin[]>();
  for (const { key, name } of loved.slice(0, count)) {
    try {
      kinOf.set(key, await kinOfArtist(name));
    } catch {
      break;
    }
  }
  return kinOf;
}

/** An empty playlist: the best of what is kept for the user, or what everybody listens to. */
async function forNobody(avoid: readonly Track[]): Promise<Track[]> {
  const pool = await loadPool();
  const best = weave((pool?.circles ?? []).map(({ found }) => found.slice(0, SUGGESTED)));
  const tracks =
    best.length > 0 ? best.map(({ track }) => track) : (await loadCollection(LOCAL_CHART)).tracks;
  const known = await knownIn([], avoid);
  return tracks
    .filter(
      (track) => known.welcome(track, keyOf(track.artist)) > 0 && !known.hasSong('', songName(track.title)),
    )
    .slice(0, SUGGESTED);
}
