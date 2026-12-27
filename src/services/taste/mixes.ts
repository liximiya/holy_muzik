import { create } from 'zustand';

import {
  allMixes,
  forgetAdvice,
  forgetMixes,
  forgottenSongs,
  repeatedSongs,
  saveMix,
  songsBy,
  tracksOfMix,
  type Mix,
  type OwnSong,
} from '@/db/taste';
import { countTracks, forgetLyrics, tasteOf } from '@/db/library';
import { refreshLibrary } from '@/lib/queryClient';
import { draw, luckOf } from '@/lib/random';
import { wait } from '@/lib/wait';
import { artistKey, mainArtist, normalize, songName } from '@/providers/matching';
import type { Release, Track } from '@/providers/types';
import { fetchCollection } from '@/services/collections';
import { LOCAL_CHART } from '@/services/showcase';
import { isSourceEnabled } from '@/store/settings';
import { readJson, writeJson } from '@/store/storage';

import {
  hitsBy,
  hitsOf,
  kinOfArtist,
  knownHits,
  latestOf,
  photoOf,
  radioOf,
  radiosSince,
  songsOf,
  type Radio,
} from './advice';
import { dateKey, dayStart, weekStart } from './calendar';
import { composeDay, composeWeek } from './compose';
import {
  circlesOf,
  isRealSong,
  neighbourhoods,
  shares,
  songsNear,
  strangersNear,
  apart,
  type Circle,
  type Found,
  type Hits,
  type Kin,
  type Nearby,
  type Stranger,
} from './engine';
import { genresOf, saveGenres } from './genres';
import { idsOf, isKnown, keyOf, knownTo, readNames, songId, welcomeTo } from './known';
import { poolOf, savePool } from './pool';
import { artistOpinion, drawPortrait, FEWEST_ARTISTS, songOpinion, type Portrait } from './portrait';

/**
 * Playlists the app puts together for the user: the discovery of the week, a mix of the day for
 * each kind of music they like, new releases, forgotten favourites. They are made on the phone, once
 * a day, in small steps between other things, and are then ready at any moment, offline too.
 */

const DAY_MS = 86_400_000;
/** So many songs are asked about to begin with, and then a few more every day: the choice grows. */
const RADIOS = 14;
const FEWEST_RADIOS = 2;
/** What is played after the fourth song of an artist is nearly the same. */
const SEEDS_BY_ARTIST = 3;
const RADIOS_A_DAY = 1;
const SPARE = 3;
const RADIO_DAYS = 21;
/** The same for artists the user does not know. */
const NEAREST = 60;
const HITS_AT_FIRST = 36;
const HITS_A_DAY = 12;

const OWN_SONGS = 400;
const REMEMBERED_WEEKS = 8;
const ADVICE_DAYS = 45;
const LYRICS_DAYS = 90;

/** From 0 to 1 while the playlists are being made, otherwise null. */
export const useMaking = create<{ part: number | null }>()(() => ({ part: null }));

/** The line on the screen only moves on, and never after everything is over. */
const reach = (part: number) =>
  useMaking.setState((now) => (now.part === null ? now : { part: Math.max(now.part, part) }));

interface Made {
  at: number;
  /** How many songs the app knew then. */
  songs: number;
}

/** There is a lot to count. Between two steps the app answers to the finger. */
const breathe = () => wait(0);

const MADE = 'taste.made';
const LOOK_AGAIN_MS = 10 * 60_000;

let running: Promise<void> | null = null;
let failedAt = 0;

/** Makes what is out of date. Cheap to call when there is nothing to do. */
export function refreshMixes(): Promise<void> {
  running ??= make(Date.now())
    .catch(() => {
      // Most likely the connection is gone. What has been answered is kept, so next time it goes faster.
      failedAt = Date.now();
    })
    .finally(() => {
      running = null;
      useMaking.setState({ part: null });
    });
  return running;
}

/** After a failure there is a pause. It is of no use any more when the connection is back. */
export function forgetFailure(): void {
  failedAt = 0;
}

/** The user has told the app something about their taste, and waits for what comes out of it. */
export async function remakeMixes(): Promise<void> {
  await running;
  forgetFailure();
  writeJson(MADE, null);
  await refreshMixes();
}

/** Together with the history goes everything that was made out of it. */
export async function forgetTaste(): Promise<void> {
  await running;
  await breathe();
  await forgetMixes((await allMixes()).map(({ id }) => id));
  await savePool(null);
  saveGenres([]);
  refreshLibrary('mixes');
  await remakeMixes();
}

async function isDue(now: number): Promise<{ hasGrown: boolean } | null> {
  if (Math.abs(now - failedAt) < LOOK_AGAIN_MS) return null;
  const made = readJson<Made>(MADE);
  if (!made) return { hasGrown: true };
  // Somebody has brought their library: what was made out of three songs is no good any more.
  const hasGrown = (await countTracks()) > made.songs * 1.3 + 15;
  return hasGrown || made.at < dayStart(now) || made.at > now ? { hasGrown } : null;
}

async function make(now: number): Promise<void> {
  const due = await isDue(now);
  if (!due) return;
  await breathe();
  const portrait = await drawPortrait(now);
  if (portrait.loved.length < FEWEST_ARTISTS) return;
  useMaking.setState({ part: 0 });
  faces = new Set();

  await breathe();
  const before = await allMixes();
  const day = dateKey(dayStart(now));
  await makeFromLibrary(day, now);
  const taste = await study(portrait);
  const songs = await explore(taste, luckOf(`songs ${day}`));

  const week = before.find(({ id }) => id === 'week');
  let offered = new Set<string>();
  if (due.hasGrown || !week || week.madeAt < weekStart(now)) {
    offered = await makeWeek(taste, songs, before, now);
  } else {
    offered = idsOf(await tracksOfMix('week'));
  }
  await makeDays(taste, songs, offered, day, now);
  await breathe();
  await savePool(poolOf(taste.circles, taste.places, songs, luckOf(`pool ${day}`)));
  await makeNews(portrait, now);
  await forgetAdvice(now - ADVICE_DAYS * DAY_MS);
  await forgetLyrics(now - LYRICS_DAYS * DAY_MS);
  writeJson(MADE, { at: now, songs: await countTracks() } satisfies Made);
}

// What the user likes and what is near it

interface Taste {
  portrait: Portrait;
  circles: Circle[];
  /** The circle of everybody who is near. */
  places: ReadonlyMap<string, number>;
  strangers: Stranger[];
}

async function study(portrait: Portrait): Promise<Taste> {
  const kinOf = new Map<string, Kin[]>();
  for (const [index, { key, name }] of portrait.loved.entries()) {
    kinOf.set(key, await kinOfArtist(name));
    reach((0.35 * (index + 1)) / portrait.loved.length);
  }
  saveGenres(genresOf(portrait.loved, kinOf));
  const circles = circlesOf(portrait.loved, kinOf);
  return {
    portrait,
    circles,
    places: neighbourhoods(circles, kinOf),
    strangers: strangersNear(circles, kinOf, (key) => isKnown(portrait, key)),
  };
}

/** Own songs of each circle, the dearest first. */
async function songsOfCircles({ portrait, circles, places }: Taste): Promise<OwnSong[][]> {
  const { familiar, never } = portrait;
  const written = circles.map((): string[] => []);
  for (const [key, { written: names }] of familiar) {
    const circle = places.get(key);
    if (circle !== undefined && !never.has(artistOpinion(key))) written[circle]?.push(...names);
  }
  const songs: OwnSong[][] = [];
  for (const names of written) {
    await breathe();
    const own = await songsBy(names, OWN_SONGS);
    songs.push(own.filter(({ track }) => !never.has(songOpinion(track))));
  }
  return songs;
}

/** With so many good songs by an artist nothing has to stand in for them. */
const ENOUGH_SONGS = 6;
const GOOD = 0.9;
const STAND_IN = 1.5;

/**
 * Somebody new has named their favourites, but has no songs by them yet. The hits of these artists
 * stand in for such songs: the mixes begin with them, and everything else is found by them.
 */
async function withHitsOfNamed(
  { portrait, circles }: Taste,
  own: readonly OwnSong[][],
): Promise<OwnSong[][]> {
  const welcome = welcomeTo(portrait.never, await tasteOf());
  return Promise.all(
    circles.map(async ({ artists }, circle) => {
      const songs = new Map((own[circle] ?? []).map((song) => [songId(song.track), song]));
      for (const { key, name } of artists) {
        if (!portrait.named.has(key)) continue;
        const good = [...songs.values()].filter(
          ({ track, care }) => care >= GOOD && keyOf(track.artist) === key,
        );
        if (good.length >= ENOUGH_SONGS) continue;
        for (const track of (await hitsBy(name)).filter(isRealSong)) {
          if (welcome(track, key) === 0) continue;
          const same = songs.get(songId(track));
          const care = Math.max(same?.care ?? 0, STAND_IN);
          songs.set(songId(track), { track: same?.track ?? track, care, last: same?.last ?? null });
        }
      }
      return [...songs.values()].sort((a, b) => b.care - a.care);
    }),
  );
}

interface Songs {
  own: OwnSong[][];
  /** What the user has not heard, the best guess first. */
  found: Found[];
}

/** Collects what is played after the user's songs and what those they do not know are famous for. */
async function explore(taste: Taste, random: () => number): Promise<Songs> {
  const own = await withHitsOfNamed(taste, await songsOfCircles(taste));
  // Different services are asked, so one does not have to wait for the other.
  const steps = { done: 0, all: 0 };
  const plan = (count: number) => void (steps.all += count);
  const step = () => reach(0.35 + (0.55 * ++steps.done) / steps.all);
  const [nearby, hits] = await Promise.all([
    askRadios(taste, own, random, plan, step),
    askHits(taste, plan, step),
  ]);
  const tracks = [...nearby, ...hits].flatMap((one) => one.tracks);
  await readNames(tracks);
  const known = await knownTo(taste.portrait, tracks);
  await breathe();
  const ownIds = idsOf(own.flat().map(({ track }) => track));
  const hasSong = (artist: string, name: string) =>
    ownIds.has(`${artist}|${name}`) || known.hasSong(artist, name);
  return { own, found: songsNear(nearby, hits, taste.strangers, { ...known, hasSong }) };
}

/** What services play after some of the user's songs. Every day it is asked about a few more of them. */
async function askRadios(
  { circles, places }: Taste,
  own: readonly OwnSong[][],
  random: () => number,
  plan: (count: number) => void,
  step: () => void,
): Promise<Nearby[]> {
  const circleOf = ({ seed }: Radio) => places.get(keyOf(seed.artist));
  const answered = await radiosSince(RADIO_DAYS);
  const asked = new Set(answered.map(({ seed }) => seed.id));
  const radios = answered.filter(({ tracks }) => tracks.length > 0);
  const wanted = shares(circles, RADIOS);
  const plans = own.map((songs, circle) => {
    const have = radios.filter((radio) => circleOf(radio) === circle).length;
    const others = songs.filter(({ track }) => !asked.has(track.id));
    const singers = new Set(songs.map(({ track }) => keyOf(track.artist))).size;
    const places = Math.min(wanted[circle] ?? 0, singers * SEEDS_BY_ARTIST);
    const drawn = draw(others, others.length, ({ care }) => care ** 1.5, random).map(({ track }) => track);
    return {
      count: Math.max(FEWEST_RADIOS - have, places - have, RADIOS_A_DAY),
      // Each time by another artist, as long as there are any.
      seeds: apart(drawn, ({ artist }) => keyOf(artist), circles[circle]?.artists.length),
    };
  });
  plan(plans.reduce((sum, { count }) => sum + count, 0));
  let failures = 0;
  for (const { count, seeds } of plans) {
    let left = count;
    // A song no service knows leads nowhere, and then another one is tried.
    for (const seed of seeds.slice(0, count + SPARE)) {
      if (left === 0) break;
      try {
        const radio = await radioOf(seed, failures < 2);
        if (radio.tracks.length === 0) continue;
        radios.push(radio);
      } catch (error) {
        // One service may be out of reach. When nobody answers, there is no connection.
        if (++failures > 4) throw error;
      }
      left -= 1;
      step();
    }
  }
  const care = new Map(own.flat().map((song) => [song.track.id, song.care]));
  return radios.flatMap((radio) => {
    const circle = circleOf(radio);
    if (circle === undefined) return [];
    return [{ weight: care.get(radio.seed.id) ?? 1, circle, tracks: radio.tracks }];
  });
}

/** What the closest of those the user does not know are famous for. */
async function askHits(
  { circles, strangers }: Taste,
  plan: (count: number) => void,
  step: () => void,
): Promise<Hits[]> {
  const nearest = shares(circles, NEAREST)
    .flatMap((count, circle) =>
      strangers
        .filter(({ circle: own, kin }) => own === circle && isSourceEnabled(kin.source))
        .slice(0, count)
        .map((stranger, place) => ({ stranger, rank: place / count })),
    )
    .sort((a, b) => a.rank - b.rank);
  const hits: Hits[] = [];
  const unknown: Stranger[] = [];
  for (const { stranger } of nearest) {
    const tracks = await knownHits(stranger.kin);
    if (tracks) hits.push({ of: stranger, tracks });
    else unknown.push(stranger);
  }
  const next = unknown.slice(0, Math.max(HITS_AT_FIRST - hits.length, HITS_A_DAY));
  plan(next.length);
  for (const stranger of next) {
    hits.push({ of: stranger, tracks: await hitsOf(stranger.kin) });
    step();
  }
  return hits;
}

// The playlists

/** The first singers of a list, as they are shown under its name. */
function namesIn(tracks: readonly Track[], count = 4): string[] {
  const names = new Map(tracks.map(({ artist }) => [keyOf(artist), mainArtist(artist)]));
  return [...names.values()].slice(0, count);
}

/** Whoever already looks from one of the covers today does not need to look from another. */
let faces = new Set<string>();

/** Somebody from the list looks from its cover: the first one who is not on another cover. */
async function save(mix: Omit<Mix, 'artworkUrl'>, tracks: readonly Track[], leaders = mix.names) {
  const face = leaders.find((name) => !faces.has(artistKey(name))) ?? leaders[0];
  if (face) faces.add(artistKey(face));
  const artworkUrl =
    (face && (await photoOf(face))) ?? tracks.find((track) => track.artworkUrl)?.artworkUrl ?? null;
  await saveMix({ ...mix, artworkUrl }, tracks);
  refreshLibrary('mixes');
}

const FEWEST_SONGS = 12;
/** A library so small that these are all of its songs has nothing forgotten in it. */
const FEWEST_FORGOTTEN = 25;

/** What the library alone can tell: it takes a moment and needs no connection. */
async function makeFromLibrary(day: string, now: number): Promise<void> {
  const random = luckOf(`library ${day}`);
  const forgotten = draw(await forgottenSongs(400, now), 40, ({ care }) => care, random);
  const lists = {
    forgotten: apart(
      forgotten.map(({ track }) => track),
      ({ artist }) => keyOf(artist),
    ),
    repeat: await repeatedSongs(30, now),
  };
  for (const [id, tracks] of Object.entries(lists)) {
    const fewest = id === 'forgotten' ? FEWEST_FORGOTTEN : FEWEST_SONGS;
    if (tracks.length >= fewest) await save({ id, madeAt: now, names: namesIn(tracks) }, tracks);
    else await forgetMixes([id]);
  }
  refreshLibrary('mixes');
}

/** Returns what is in it, so that the mixes of the day do not repeat it. */
async function makeWeek(
  { circles }: Taste,
  { found }: Songs,
  before: readonly Mix[],
  now: number,
): Promise<Set<string>> {
  const past = before.filter(({ id }) => id.startsWith('week.')).sort((a, b) => b.madeAt - a.madeAt);
  const last = before.find(({ id }) => id === 'week');
  const offered = new Set<string>();
  for (const { id } of past) for (const song of idsOf(await tracksOfMix(id))) offered.add(song);
  if (last) {
    const tracks = await tracksOfMix('week');
    for (const song of idsOf(tracks)) offered.add(song);
    // Made anew in the middle of a week, it takes the place of the old one.
    if (last.madeAt < weekStart(now)) {
      await saveMix({ ...last, id: `week.${dateKey(weekStart(last.madeAt))}` }, tracks);
    }
  }
  await forgetMixes(past.slice(REMEMBERED_WEEKS - 1).map(({ id }) => id));

  // What everybody hears everywhere is no discovery.
  const chart = await fetchCollection(LOCAL_CHART).catch(() => null);
  const hits = idsOf(chart?.tracks ?? []);
  const songs = composeWeek(
    found.filter(({ artist, name }) => !offered.has(`${artist}|${name}`) && !hits.has(`${artist}|${name}`)),
    circles,
  );
  if (songs.length < FEWEST_SONGS) return new Set();
  const tracks = songs.map(({ track }) => track);
  // A discovery looks like somebody the user has not met yet.
  const strange = songs.filter(({ isNewArtist }) => isNewArtist).map(({ track }) => mainArtist(track.artist));
  await save({ id: 'week', madeAt: now, names: namesIn(tracks) }, tracks, strange.slice(0, 4));
  return idsOf(tracks);
}

async function makeDays(
  { circles }: Taste,
  { own, found }: Songs,
  offered: ReadonlySet<string>,
  day: string,
  now: number,
): Promise<void> {
  const ids: string[] = [];
  for (const [circle, { artists }] of circles.entries()) {
    await breathe();
    const near = found.filter((one) => one.circle === circle && !offered.has(`${one.artist}|${one.name}`));
    const tracks = composeDay(own[circle] ?? [], near, luckOf(`mix ${circle} ${day}`), now);
    if (tracks.length === 0) continue;
    // Every day somebody else of the dearest looks from the cover.
    const leaders = artists.slice(0, 3);
    const face = leaders[Math.floor(dayStart(now) / DAY_MS) % leaders.length];
    const names = [face, ...artists.filter((artist) => artist !== face)].flatMap((one) => one?.name ?? []);
    const id = `day.${ids.length + 1}`;
    ids.push(id);
    await save({ id, madeAt: now, names: names.slice(0, 4) }, tracks);
  }
  const old = (await allMixes()).filter(({ id }) => id.startsWith('day.') && !ids.includes(id));
  await forgetMixes(old.map(({ id }) => id));
  refreshLibrary('mixes');
}

/** An old recording under a new cover, a talk about it, or what an album only opens and closes with. */
const OLD =
  /\b(remaster\w*|anniversary|commentary|interview|greatest hits|best of|the essential|live (at|from|in|on|sessions?|version)|intro|outro|skit|interlude|intervyu)\b/;
const isOld = (title: string) => OLD.test(normalize(title));

const NEWS_DAYS = 45;
const NEWS_SONGS = 30;

/** Songs out of the latest albums and singles of the artists the user listens to. */
async function makeNews(portrait: Portrait, now: number): Promise<void> {
  const { loved } = portrait;
  const since = dateKey(now - NEWS_DAYS * DAY_MS);
  const today = dateKey(now);
  const fresh: Release[] = [];
  for (const [index, { name }] of loved.entries()) {
    const latest = await latestOf(name);
    const news = latest.filter(({ date, title }) => date >= since && date <= today && !isOld(title));
    fresh.push(...news.slice(0, 2));
    reach(0.9 + (0.07 * (index + 1)) / loved.length);
  }
  const releases = [...new Map(fresh.map((release) => [release.sourceId, release])).values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, NEWS_SONGS);
  const found: Track[] = [];
  for (const release of releases) {
    const all = (await songsOf(release)).filter((track) => isRealSong(track) && !isOld(track.title));
    found.push(...all.slice(0, release.type === 'single' ? 1 : 3));
  }
  const { hasSong, welcome } = await knownTo(portrait, found);
  const songs = new Map<string, Track>();
  for (const track of found) {
    const artist = keyOf(track.artist);
    const isNew = !hasSong(artist, songName(track.title)) && !songs.has(songId(track));
    if (isNew && welcome(track, artist) > 0) songs.set(songId(track), track);
  }
  const tracks = apart([...songs.values()].slice(0, NEWS_SONGS), ({ artist }) => keyOf(artist));
  if (tracks.length >= FEWEST_SONGS / 2) {
    await save({ id: 'news', madeAt: now, names: namesIn(tracks) }, tracks);
  } else {
    await forgetMixes(['news']);
    refreshLibrary('mixes');
  }
}
