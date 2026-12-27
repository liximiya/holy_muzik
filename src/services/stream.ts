import HolyPlayer from 'holy-player';

import { likedTracks, recentTracks, someKeptTracks, tasteOf } from '@/db/library';
import { reactionsSince } from '@/db/taste';
import { inTurn, pick, shuffled } from '@/lib/random';
import { artistKey, mainArtist } from '@/providers/matching';
import type { Track } from '@/providers/types';
import { isAtHand } from '@/store/downloads';

import { loadCollection } from './collections';
import { phoneTracks } from './phoneMusic';
import { similarTracks } from './player/similar';
import { LOCAL_CHART } from './showcase';
import { hitsBy, radioOf } from './taste/advice';
import { composeStream } from './taste/compose';
import { apart, songsNear } from './taste/engine';
import { keyOf, knownTo, welcomeTo } from './taste/known';
import { loadPool, type Pool } from './taste/pool';
import { drawPortrait, isRefusedBy, refusals } from './taste/portrait';

/** The stream grows out of so many songs at once. */
const SEEDS = 3;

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

/** Songs by the favourites of somebody who has named them but has not played anything yet. */
async function hitsOfNamed(): Promise<Track[]> {
  const { loved } = await drawPortrait();
  const lists = await Promise.all(pick(loved, SEEDS).map(({ name }) => hitsBy(name).catch(() => [])));
  return lists.flatMap((hits) => pick(hits, 1));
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

/** So long what the user has heard, liked and switched off steers the stream. */
const EVENING_MS = 4 * 60 * 60_000;
/** A list shorter than this is no stream. */
const FEWEST = 5;

/** Out of what has been gathered for the user. Nobody is asked, except about a song they have just liked. */
async function gathered(played: readonly Track[]): Promise<Track[]> {
  const pool = await loadPool();
  if (!pool || pool.circles.length === 0) return [];
  const now = Date.now();
  const [lately, taste, never] = await Promise.all([
    reactionsSince(now - EVENING_MS),
    tasteOf(now),
    refusals(),
  ]);
  const welcome = welcomeTo(never, taste);
  const inStream = new Set(played.map(({ id }) => id));
  const liked = lately.find(({ track, kind }) => kind === 'liked' && inStream.has(track.id))?.track;
  return composeStream(liked ? await withMoreLike(liked, pool) : pool, {
    played,
    reactions: lately.map(({ track, kind, at }) => ({ artist: keyOf(track.artist), kind, agoMs: now - at })),
    rate: (track, artist) => welcome(track, artist) * (taste.heard.has(track.id) ? 0.2 : 1),
    random: Math.random,
    now,
  });
}

/** A new song the user has liked leads to others like it. */
async function withMoreLike(liked: Track, pool: Pool): Promise<Pool> {
  const { tracks } = await radioOf(liked, true).catch(() => ({ tracks: [] }));
  if (tracks.length === 0) return pool;
  const circle = pool.places[keyOf(liked.artist)] ?? 0;
  const known = await knownTo(await drawPortrait(), tracks);
  const found = songsNear([{ weight: 1, circle, tracks }], [], [], known);
  return {
    ...pool,
    circles: pool.circles.map((one, index) =>
      index === circle ? { ...one, found: [...found, ...one.found] } : one,
    ),
  };
}

const AT_HAND = 25;

/** Without a connection: what is on the phone, in another order every time. */
export async function songsAtHand(played: readonly Track[]): Promise<Track[]> {
  const [all, never] = await Promise.all([phoneTracks(), refusals()]);
  const isRefused = isRefusedBy(never);
  const songs = all.filter((track) => isAtHand(track) && !isRefused(track));
  const heard = new Set(played.map(({ id }) => id));
  const others = songs.filter(({ id }) => !heard.has(id));
  const order = shuffled(others.length > 0 ? others : songs).slice(0, AT_HAND);
  return apart(order, ({ artist }) => keyOf(artist));
}

/** Music to the user's taste. */
export async function streamTracks(avoid: readonly Track[] = []): Promise<Track[]> {
  if (!HolyPlayer.isOnline()) {
    const own = await songsAtHand(avoid);
    if (own.length > 0) return own;
  }
  const ready = await gathered(avoid).catch(() => []);
  if (ready.length >= FEWEST) return ready;
  const own = await streamSeeds();
  const named = own.length > 0 ? [] : await hitsOfNamed();
  const seeds = own.length > 0 ? own : named;
  if (seeds.length > 0) {
    const heard = new Set(avoid.map(({ id }) => id));
    const found = await similarTracks(seeds, avoid);
    const songs = inTurn(
      named.filter(({ id }) => !heard.has(id)),
      found,
    );
    if (songs.length > 0) return songs;
  }
  return firstTracks(avoid);
}
