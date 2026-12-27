/**
 * How the app guesses what else somebody will like. No server and no neural network: services
 * tell who is listened to together with whom, and here it is counted for this one listener.
 *
 * Tried on the playlists of real people: a third of their songs was hidden, and the numbers
 * below are those with which most of the hidden artists were found.
 *
 * Nothing here touches the network, the database or the screen.
 */
import { artistKey, mainArtist, songName, versionsOf } from '@/providers/matching';
import type { SimilarArtist, Track } from '@/providers/types';

/** An artist the user listens to, and how much they mean. */
export interface Loved {
  /** See `artistKey`. */
  key: string;
  name: string;
  weight: number;
}

/** An artist a service puts next to another one. */
export interface Kin extends SimilarArtist {
  key: string;
}

/** Whom each artist is like, the closest first. */
export type KinOf = ReadonlyMap<string, readonly Kin[]>;

/** Artists of one kind: most people listen to several kinds of music. */
export interface Circle {
  /** The dearest first. */
  artists: Loved[];
  weight: number;
}

/** The first of the similar artists is much closer than the last one. */
const closeness = (place: number) => 1 / (1 + place / 12);

/** An artist as everybody who is near them. Two of them are alike if they have the same neighbours. */
function portraitOf(key: string, kin: readonly Kin[]): Map<string, number> {
  const portrait = new Map([[key, 1.2]]);
  kin.forEach((other, place) =>
    portrait.set(other.key, Math.max(portrait.get(other.key) ?? 0, closeness(place))),
  );
  return portrait;
}

function sharedBy(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): number {
  let shared = 0;
  for (const [key, value] of a) shared += value * (b.get(key) ?? 0);
  return shared;
}

/** Everybody against everybody: from 0 for strangers to 1 for the same neighbours in the same order. */
function likenessOf(portraits: readonly ReadonlyMap<string, number>[]): number[][] {
  const lengths = portraits.map((portrait) => Math.sqrt(sharedBy(portrait, portrait)) || 1);
  return portraits.map((a, i) =>
    portraits.map((b, j) => (i === j ? 1 : sharedBy(a, b) / ((lengths[i] ?? 1) * (lengths[j] ?? 1)))),
  );
}

/** Two groups less alike than this are different music. */
const APART = 0.13;
/** Somebody alone still has something in common with those they are this much like. */
const DISTANT = 0.035;
/** A circle that means less than this part of the whole is not worth a playlist of its own. */
const SMALL = 0.06;
/** Whoever listens to one kind of music gets it in several parts, if there are enough artists. */
const ENOUGH = 3;
const MANY = 8;

/**
 * Sorts artists into kinds of music. The two groups that are the most alike are joined, until none
 * are alike any more; those who are left alone go to whoever is the closest.
 */
export function circlesOf(loved: readonly Loved[], kinOf: KinOf, most = 6): Circle[] {
  const alike = likenessOf(loved.map(({ key }) => portraitOf(key, kinOf.get(key) ?? [])));
  /** On the average between everybody in one group and everybody in the other. */
  const between = (a: readonly number[], b: readonly number[]) => {
    let sum = 0;
    for (const i of a) for (const j of b) sum += alike[i]?.[j] ?? 0;
    return sum / (a.length * b.length);
  };
  const weigh = (group: readonly number[]) =>
    group.reduce((sum, index) => sum + (loved[index]?.weight ?? 0), 0);

  const groups = loved.map((_, index) => [index]);
  for (;;) {
    let best = { score: APART, a: -1, b: -1 };
    groups.forEach((a, i) => {
      for (let j = i + 1; j < groups.length; j++) {
        const score = between(a, groups[j] ?? []);
        if (score > best.score) best = { score, a: i, b: j };
      }
    });
    if (best.a < 0) break;
    const [joined = []] = groups.splice(best.b, 1);
    groups[best.a]?.push(...joined);
  }

  const least = weigh(loved.map((_, index) => index)) * SMALL;
  const isLarge = (group: readonly number[]) => weigh(group) >= least;
  const circles = groups.filter(isLarge);
  for (const group of groups.filter((one) => !isLarge(one))) {
    const [closest] = circles
      .map((circle) => ({ circle, score: between(group, circle) }))
      .sort((a, b) => b.score - a.score);
    if (closest && closest.score >= DISTANT) closest.circle.push(...group);
  }

  while (circles.length < ENOUGH) {
    const largest = circles.reduce((a, b) => (b.length > a.length ? b : a), []);
    const [one, other] = largest.length >= MANY ? halves(largest, alike) : [];
    if (!one || !other) break;
    circles.splice(circles.indexOf(largest), 1, one, other);
  }

  return circles
    .map((group) => ({
      artists: group.flatMap((index) => loved[index] ?? []).sort((a, b) => b.weight - a.weight),
      weight: weigh(group),
    }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, most);
}

/** The two who are the least alike lead, and everybody else goes to whoever is closer. */
function halves(group: readonly number[], alike: readonly (readonly number[])[]): number[][] {
  let poles: [number, number] | undefined;
  let least = Infinity;
  for (const a of group) {
    for (const b of group) {
      const score = alike[a]?.[b] ?? 0;
      if (a < b && score < least) [least, poles] = [score, [a, b]];
    }
  }
  if (!poles) return [];
  const [a, b] = poles;
  const isFirst = (index: number) => (alike[index]?.[a] ?? 0) >= (alike[index]?.[b] ?? 0);
  const parts = [group.filter(isFirst), group.filter((index) => !isFirst(index))];
  return parts.every(({ length }) => length >= ENOUGH) ? parts : [];
}

/** An artist the user does not know yet, and why they may like them. */
export interface Stranger {
  kin: Kin;
  /** 1 for the closest of all. */
  score: number;
  /** The number of the circle they belong to. */
  circle: number;
  /** The favourites they are like, the closest first. */
  like: Loved[];
}

/**
 * Artists close to the favourites. Somebody who is near five of them is a better guess than
 * somebody who stands first next to one.
 */
export function strangersNear(
  circles: readonly Circle[],
  kinOf: KinOf,
  isKnown: (key: string) => boolean,
): Stranger[] {
  const found = new Map<string, { kin: Kin; votes: { by: Loved; circle: number; vote: number }[] }>();
  circles.forEach(({ artists }, circle) => {
    for (const by of artists) {
      kinOf.get(by.key)?.forEach((kin, place) => {
        if (!kin.key || isKnown(kin.key)) return;
        const one = found.get(kin.key) ?? { kin, votes: [] };
        one.votes.push({ by, circle, vote: by.weight * closeness(place) });
        found.set(kin.key, one);
      });
    }
  });
  const strangers = [...found.values()].map(({ kin, votes }) => ({
    kin,
    score: votes.reduce((sum, { vote }) => sum + vote, 0),
    circle: strongest(votes),
    like: votes.sort((a, b) => b.vote - a.vote).map(({ by }) => by),
  }));
  const best = Math.max(...strangers.map(({ score }) => score));
  return strangers
    .map((stranger) => ({ ...stranger, score: stranger.score / best }))
    .sort((a, b) => b.score - a.score);
}

interface Vote {
  circle: number;
  vote: number;
}

/** The circle that has given the most votes. */
function strongest(votes: readonly Vote[]): number {
  const sums = new Map<number, number>();
  for (const { circle, vote } of votes) sums.set(circle, (sums.get(circle) ?? 0) + vote);
  return [...sums].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/** Which circle everybody near the favourites belongs to, known to the user or not. */
export function neighbourhoods(circles: readonly Circle[], kinOf: KinOf): Map<string, number> {
  const votes = new Map<string, Vote[]>();
  circles.forEach(({ artists }, circle) => {
    for (const by of artists) {
      kinOf.get(by.key)?.forEach(({ key }, place) => {
        const all = votes.get(key) ?? [];
        all.push({ circle, vote: by.weight * closeness(place) });
        votes.set(key, all);
      });
    }
  });
  const found = new Map([...votes].map(([key, all]) => [key, strongest(all)]));
  circles.forEach(({ artists }, circle) => artists.forEach(({ key }) => found.set(key, circle)));
  return found;
}

// Songs

/** What a service plays after one of the user's songs. */
export interface Nearby {
  /** How dear the song is that they were found by. */
  weight: number;
  /** The number of the circle it belongs to. */
  circle: number;
  tracks: readonly Track[];
}

/** The best known songs of an artist the user does not know. */
export interface Hits {
  of: Stranger;
  tracks: readonly Track[];
}

/** What the user has already heard, and whom they know. */
export interface Known {
  hasSong: (artist: string, name: string) => boolean;
  hasArtist: (artist: string) => boolean;
  /** 0 for what must never be offered, less than 1 for what was switched off or offered lately. */
  welcome: (track: Track, artist: string) => number;
}

/** A song worth offering. */
export interface Found {
  track: Track;
  /** The key of whoever sings it. */
  artist: string;
  name: string;
  circle: number;
  score: number;
  /** Nobody has heard of the artist yet either. */
  isNewArtist: boolean;
}

/** In a list of what is played next the first ten are nearly equal, and then every next one means less. */
const HEAD = 10;
/** How much is added when the artist themselves is close to the favourites. */
const KINDRED = 0.3;
/** A hit of a close artist against the best song of all: services know better which song to play next. */
const HIT = 0.5;
const HIT_STEP = 4;

/** Somebody no service puts near the favourites, met after one song only, is most likely there by chance. */
const CHANCE = 0.5;

const SHORTEST_MS = 60_000;
const LONGEST_MS = 720_000;
/** «Song A x Song B», «Somebody - Song» uploaded by somebody else, whole sentences instead of a name. */
const HOMEMADE = /\s[xх×]\s|\s[-–—|]\s|#/i;
const LONGEST_NAME = 60;
/** «Single Ladies (Put a Ring on It) (из фильма «Доктор Стрэндж»)» is still a short name. */
const REMARKS = /[([][^)\]]*[)\]]/g;

/** The song itself: no jingles, mixes an hour long, remixes or what listeners have cut together at home. */
export function isRealSong({ title, durationMs }: Track): boolean {
  return (
    versionsOf(title).length === 0 &&
    !HOMEMADE.test(title) &&
    title.replace(REMARKS, '').length <= LONGEST_NAME &&
    (durationMs === 0 || (durationMs >= SHORTEST_MS && durationMs <= LONGEST_MS))
  );
}

/**
 * Songs the user has not heard, the best guess first. Each of the user's own songs votes for what
 * is played after it; a song several of them lead to wins over a hit that follows one.
 */
export function songsNear(
  nearby: readonly Nearby[],
  hits: readonly Hits[],
  strangers: readonly Stranger[],
  known: Known,
): Found[] {
  const kindred = new Map(strangers.map(({ kin, score }) => [kin.key, score]));
  const found = new Map<string, Omit<Found, 'circle' | 'score'> & { votes: Vote[] }>();
  const meet = (track: Track) => {
    const artist = artistKey(mainArtist(track.artist));
    const name = songName(track.title);
    if (!artist || !isRealSong(track) || known.hasSong(artist, name)) return null;
    const id = `${artist}|${name}`;
    const one = found.get(id) ?? {
      track,
      artist,
      name,
      isNewArtist: !known.hasArtist(artist),
      votes: [],
    };
    found.set(id, one);
    return one;
  };
  for (const { weight, circle, tracks } of nearby) {
    tracks.forEach((track, place) =>
      meet(track)?.votes.push({ circle, vote: Math.sqrt(weight) / (place + HEAD) }),
    );
  }
  const sum = (votes: readonly Vote[]) => votes.reduce((all, { vote }) => all + vote, 0);
  const best = Math.max(...[...found.values()].map(({ votes }) => sum(votes)), 1e-9);

  for (const { of, tracks } of hits) {
    // A song sung as a guest says little about the artist.
    const own = tracks.filter(({ artist }) => artistKey(mainArtist(artist)) === of.kin.key);
    own.filter(isRealSong).forEach((track, place) => {
      const vote = (best * HIT * of.score) / (1 + place / HIT_STEP);
      meet(track)?.votes.push({ circle: of.circle, vote });
    });
  }
  return [...found.values()]
    .map(({ votes, ...one }) => {
      const near = kindred.get(one.artist);
      const isByChance = near === undefined && one.isNewArtist && votes.length === 1;
      const score = (sum(votes) / best + KINDRED * (near ?? 0)) * (isByChance ? CHANCE : 1);
      return {
        ...one,
        circle: strongest(votes),
        score: score * known.welcome(one.track, one.artist),
      };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score);
}

/**
 * How many places each circle gets. In proportion to what it means, but a little evened out, so
 * that a small love is not lost next to a great one.
 */
export function shares(circles: readonly Pick<Circle, 'weight'>[], places: number): number[] {
  const parts = circles.map(({ weight }) => weight ** 0.75);
  const total = parts.reduce((sum, part) => sum + part, 0) || 1;
  const exact = parts.map((part) => (part / total) * places);
  const whole = exact.map(Math.floor);
  const rest = exact
    .map((value, index) => ({ index, part: value - Math.floor(value) }))
    .sort((a, b) => b.part - a.part);
  let left = places - whole.reduce((sum, value) => sum + value, 0);
  for (const { index } of rest) {
    if (left-- <= 0) break;
    whole[index] = (whole[index] ?? 0) + 1;
  }
  return whole;
}

/**
 * Takes the best, but not too much of one artist. `limit` tells how many songs of an artist may be
 * taken; `taken` goes on from one call to the next.
 */
export function pickBest(
  found: readonly Found[],
  places: number,
  limit: (one: Found) => number,
  taken: Map<string, number> = new Map(),
): Found[] {
  const chosen: Found[] = [];
  for (const one of found) {
    if (chosen.length >= places) break;
    if ((taken.get(one.artist) ?? 0) >= limit(one)) continue;
    taken.set(one.artist, (taken.get(one.artist) ?? 0) + 1);
    chosen.push(one);
  }
  return chosen;
}

/**
 * Lays several lists into one so that each of them is spread evenly over the whole length and
 * keeps its own order: of ten and five songs every third is from the second list.
 */
export function weave<T>(lists: readonly (readonly T[])[]): T[] {
  return lists
    .flatMap((list, order) =>
      list.map((item, place) => ({ item, at: (place + 0.5) / list.length + order * 1e-3 })),
    )
    .sort((a, b) => a.at - b.at)
    .map(({ item }) => item);
}

/** Moves songs a little, so that the same artist does not come again at once. */
export function apart<T>(items: readonly T[], artistOf: (item: T) => string, rest = 3): T[] {
  const waiting = items.map((item) => ({ item, artist: artistOf(item) }));
  const order: typeof waiting = [];
  while (waiting.length > 0) {
    const recent = new Set(order.slice(-rest).map(({ artist }) => artist));
    const next = waiting.findIndex(({ artist }) => !recent.has(artist));
    order.push(...waiting.splice(Math.max(0, next), 1));
  }
  return order.map(({ item }) => item);
}
