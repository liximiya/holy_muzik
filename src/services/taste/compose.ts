import type { OwnSong } from '@/db/taste';
import { draw } from '@/lib/random';
import { artistKey, isSameSong, mainArtist, songName } from '@/providers/matching';
import type { Track } from '@/providers/types';

import { apart, pickBest, shares, weave, type Circle, type Found } from './engine';
import type { Pool } from './pool';

/** How playlists are put together out of what has been found. No network and no database here either. */

const DAY_MS = 86_400_000;

export const WEEK_SONGS = 30;
/** A few new songs by artists they know make people trust the rest of the list. */
const ACQUAINTED = 0.2;

/**
 * The discovery of the week: every kind of music the user listens to gets its share, each song is
 * by another artist, and most of them the user does not know at all.
 */
export function composeWeek(found: readonly Found[], circles: readonly Circle[]): Found[] {
  const taken = new Map<string, number>();
  const once = () => 1;
  const places = shares(circles, WEEK_SONGS);
  const lists = places.map((count, circle) => {
    const near = found.filter((one) => one.circle === circle);
    const known = near.filter(({ isNewArtist }) => !isNewArtist);
    const acquainted = pickBest(known, Math.round(count * ACQUAINTED), once, taken);
    const strange = near.filter(({ isNewArtist }) => isNewArtist);
    return { acquainted, strange: pickBest(strange, count - acquainted.length, once, taken) };
  });
  const isFull = () => [...taken.values()].reduce((sum, count) => sum + count, 0) >= WEEK_SONGS;
  // Somewhere there was too little: the best of what is left, wherever it is from.
  for (const one of isFull() ? [] : found) {
    lists[one.circle]?.strange.push(...pickBest([one], 1, once, taken));
    if (isFull()) break;
  }
  const mixed = lists.map(({ acquainted, strange }) => weave([strange, acquainted]));
  return apart(weave(mixed), ({ artist }) => artist);
}

export const DAY_SONGS = 45;
/** Such a part of the songs the user knows and loves. */
const FAMILIAR = 0.55;
/** So many of one artist, and more if there are only a few artists. */
const FAMILIAR_BY_ARTIST = 3;
const FAMILIAR_AT_MOST = 6;
const NEW_BY_ARTIST = 2;
/** A list shorter than this is not worth a card. */
const FEWEST = 12;
const FEWEST_NEW = 18;

/** Even a favourite song needs some rest. */
export function restOf(last: number | null, now: number): number {
  if (last === null) return 1;
  const days = (now - last) / DAY_MS;
  return days < 1 ? 0.1 : days < 2 ? 0.35 : days < 5 ? 0.7 : 1;
}

/**
 * A mix for the day out of one kind of music: mostly songs the user loves, other ones every day,
 * and between them new ones that go well with them.
 */
export function composeDay(
  own: readonly OwnSong[],
  found: readonly Found[],
  random: () => number,
  now: number,
): Track[] {
  const key = (track: Track) => artistKey(mainArtist(track.artist));
  const count = Math.round(DAY_SONGS * FAMILIAR);
  const artists = new Set(own.map(({ track }) => key(track))).size;
  const loved = limited(
    draw(own, own.length, ({ care, last }) => care ** 1.3 * restOf(last, now), random),
    ({ track }) => key(track),
    Math.min(FAMILIAR_AT_MOST, Math.max(FAMILIAR_BY_ARTIST, Math.ceil(count / artists))),
  ).slice(0, count);
  // Whoever has few songs of their own gets more new ones, but not a list of strangers only.
  const room = Math.min(DAY_SONGS - loved.length, Math.max(Math.round(loved.length * 1.3), FEWEST_NEW));
  const fresh = limited(
    draw(found, found.length, ({ score }) => score ** 2, random),
    ({ artist }) => artist,
    NEW_BY_ARTIST,
  ).slice(0, room);
  if (loved.length + fresh.length < FEWEST) return [];
  // It begins with something familiar.
  const [first, ...others] = loved.map(({ track }) => track);
  const rest = weave([others, fresh.map(({ track }) => track)]);
  return apart(first ? [first, ...rest] : rest, key);
}

function limited<T>(items: readonly T[], keyOf: (item: T) => string, most: number): T[] {
  const taken = new Map<string, number>();
  return items.filter((item) => {
    const count = (taken.get(keyOf(item)) ?? 0) + 1;
    taken.set(keyOf(item), count);
    return count <= most;
  });
}

// The stream

/** What the user has just said about a song, by listening to it, liking it or switching it off. */
export interface Reaction {
  /** The key of whoever sings it. */
  artist: string;
  kind: 'liked' | 'chosen' | 'offered' | 'skipped';
  agoMs: number;
}

const STREAM_SONGS = 12;
/** The next song is most likely of the same kind: music flows, and does not jump at every step. */
const STAY = 0.6;
/** After so many new songs there comes one the user knows. */
const NEW_IN_A_ROW = 2;
const STREAM_REST = 4;
const WORTH = { liked: 0.5, chosen: 0.15, offered: 0.12, skipped: -0.35 };
const FORGETS_MS = 45 * 60_000;
const DRAWN = 40;

/** How the user feels about something now: 1 as always, more or less after what they have just heard. */
function moodAfter(reactions: readonly Reaction[]): number {
  const sum = reactions.reduce(
    (all, { kind, agoMs }) => all + WORTH[kind] * 0.5 ** (Math.max(0, agoMs) / FORGETS_MS),
    0,
  );
  return Math.min(4, Math.max(0.2, Math.exp(sum)));
}

interface StreamOptions {
  /** What has already been in the stream, the last song at the end. */
  played: readonly Track[];
  reactions: readonly Reaction[];
  /** 0 for what must not be played, less than 1 for what is better left for later. */
  rate: (track: Track, artist: string) => number;
  random: () => number;
  now: number;
}

/**
 * The next songs of the endless music: new ones, and now and then one the user loves. Every skip
 * and every like changes what kind of music and which artists come next.
 */
export function composeStream(pool: Pool, { played, reactions, rate, random, now }: StreamOptions): Track[] {
  const keyOf = (track: Track) => artistKey(mainArtist(track.artist));
  const feelings = new Map(
    [...new Set(reactions.map(({ artist }) => artist))].map((key) => [
      key,
      moodAfter(reactions.filter(({ artist }) => artist === key)) ** 2,
    ]),
  );
  const feeling = (artist: string) => feelings.get(artist) ?? 1;
  const moods = pool.circles.map((_, circle) =>
    moodAfter(reactions.filter(({ artist }) => pool.places[artist] === circle)),
  );
  const lists = pool.circles.map(({ own, found }) => ({
    own: draw(
      own,
      DRAWN,
      ({ track, care, last }) =>
        care ** 1.3 * restOf(last, now) * rate(track, keyOf(track)) * feeling(keyOf(track)),
      random,
    ).map(({ track }) => track),
    found: draw(
      found,
      DRAWN,
      ({ track, artist, score }) => score ** 2 * rate(track, artist) * feeling(artist),
      random,
    ).map(({ track }) => track),
  }));

  const names = played.map(({ title }) => songName(title));
  const singers = played.map(keyOf);
  const take = (list: Track[] | undefined, rest: number): Track | undefined => {
    const resting = new Set(singers.slice(-rest));
    const place = list?.findIndex((track) => {
      const name = songName(track.title);
      return !resting.has(keyOf(track)) && !names.some((other) => isSameSong(other, name));
    });
    return place === undefined || place < 0 ? undefined : list?.splice(place, 1)[0];
  };

  const last = played[played.length - 1];
  let circle = last ? pool.places[keyOf(last)] : undefined;
  // It begins with something familiar.
  let sinceOwn = last ? Math.floor(random() * NEW_IN_A_ROW) : NEW_IN_A_ROW;
  const songs: Track[] = [];
  while (songs.length < STREAM_SONGS) {
    const others = draw(
      [...lists.keys()],
      lists.length,
      (index) => (pool.circles[index]?.weight ?? 0) ** 0.75 * (moods[index] ?? 1),
      random,
    );
    const stays = circle !== undefined && random() < STAY * Math.min(1, moods[circle] ?? 0);
    const order = stays && circle !== undefined ? [circle, ...others] : others;
    const kinds = sinceOwn >= NEW_IN_A_ROW ? (['own', 'found'] as const) : (['found', 'own'] as const);
    // Whoever loves only a few artists hears them more often.
    const next = first([STREAM_REST, 1], (rest) =>
      first(kinds, (kind) =>
        first(order, (index) => {
          const track = take(lists[index]?.[kind], rest);
          return track && { track, kind, index };
        }),
      ),
    );
    if (!next) break;
    songs.push(next.track);
    names.push(songName(next.track.title));
    singers.push(keyOf(next.track));
    circle = next.index;
    sinceOwn = next.kind === 'own' ? 0 : sinceOwn + 1;
  }
  return songs;
}

/** The first answer that is not empty. */
function first<T, R>(items: readonly T[], ask: (item: T) => R | undefined): R | undefined {
  for (const item of items) {
    const answer = ask(item);
    if (answer !== undefined) return answer;
  }
  return undefined;
}
