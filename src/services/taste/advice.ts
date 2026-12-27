import { answersSince, saveAdvice, savedAdvice } from '@/db/taste';
import { isAbortError } from '@/lib/http';
import { wait } from '@/lib/wait';
import { artistKey, isNamedLike, mainArtist, songName } from '@/providers/matching';
import { deezer, providerOf, youtube } from '@/providers/registry';
import {
  ProviderError,
  type Release,
  type SimilarArtist,
  type SourceId,
  type Track,
} from '@/providers/types';
import { findArtist, savedArtist } from '@/services/artists';
import { loadCollection } from '@/services/collections';
import { findOnYouTube } from '@/services/player/resolver';
import { isSourceEnabled } from '@/store/settings';

import type { Kin } from './engine';

/**
 * Asks services who is like whom and what is listened to together. There is one question at a time
 * for each service, with a pause before it, and what has been answered is kept.
 */

const DAY_MS = 86_400_000;
const KEEP = { kin: 30 * DAY_MS, hits: 30 * DAY_MS, radio: 21 * DAY_MS, latest: 2 * DAY_MS };
const PAUSE_MS = 300;
/** The service has asked to be left alone for a while. */
const BUSY_MS = 25_000;
const TRIES = 3;

/** Several lists may be in the making at once, and their questions take turns. */
const lines = new Map<SourceId, Promise<unknown>>();

/** The answer, or null if this service knows nothing about it. Throws if there is no connection. */
function ask<T>(service: SourceId, question: () => Promise<T>): Promise<T | null> {
  const turn = (lines.get(service) ?? Promise.resolve()).then(() => insist(question));
  lines.set(
    service,
    turn.catch(() => undefined),
  );
  return turn;
}

async function insist<T>(question: () => Promise<T>): Promise<T | null> {
  for (let attempt = 1; ; attempt++) {
    await wait(PAUSE_MS);
    try {
      return await question();
    } catch (error) {
      if (isAbortError(error)) throw error;
      if (!(error instanceof ProviderError) || error.code === 'network') throw error;
      if (error.status !== 429) return null;
      if (attempt === TRIES) throw error;
      await wait(BUSY_MS);
    }
  }
}

/** What has been answered before. Such answers come by the hundred, and the app must not freeze meanwhile. */
async function recall<T>(id: string, keepMs: number): Promise<T | null> {
  await wait(0);
  return savedAdvice<T>(id, Date.now() - keepMs);
}

/** Several lists may want to know the same thing at once. */
const expected = new Map<string, Promise<unknown>>();

function remember<T>(id: string, keepMs: number, question: () => Promise<T>): Promise<T> {
  const find = async () => {
    const saved = await recall<T>(id, keepMs);
    if (saved) return saved;
    const answer = await question();
    await saveAdvice(id, answer);
    return answer;
  };
  const answer = (expected.get(id) as Promise<T> | undefined) ?? find();
  expected.set(id, answer);
  return answer.finally(() => expected.delete(id));
}

/** Where to ask about an artist. A place that is already known costs nothing. */
async function findPlace(name: string) {
  const place = savedArtist(name) ?? (await ask('yandex', () => findArtist(name)));
  return place && { ...place, provider: providerOf(place.source) };
}

/** Whom an artist is like, the closest first. */
export async function kinOfArtist(name: string): Promise<Kin[]> {
  const place = await findPlace(name);
  if (!place?.provider.getSimilarArtists) return [];
  const { source, sourceId, provider } = place;
  const found = await remember<SimilarArtist[]>(
    `kin:${source}:${sourceId}`,
    KEEP.kin,
    async () => (await ask(source, async () => provider.getSimilarArtists?.(sourceId))) ?? [],
  );
  return found.map((artist) => ({ ...artist, key: artistKey(artist.name) }));
}

const HITS = 8;
/** Among the best known songs of an artist there are many where they are only a guest. */
const ASKED_FOR = 20;
/** With fewer songs of their own the service does not have what they are known for. */
const FEWEST_HITS = 4;

type Artist = Pick<Kin, 'source' | 'sourceId' | 'name'>;
const hitsId = ({ source, sourceId }: Artist) => `hits:${source}:${sourceId}`;

/** The best known songs of an artist, if they have already been asked for. */
export function knownHits(artist: Artist): Promise<Track[] | null> {
  return recall(hitsId(artist), KEEP.hits);
}

/** The best known songs of an artist. */
export function hitsOf(artist: Artist): Promise<Track[]> {
  const { source, sourceId, name } = artist;
  const key = artistKey(name);
  const own = (tracks: readonly Track[] | null | undefined) =>
    (tracks ?? []).filter((track) => artistKey(mainArtist(track.artist)) === key);
  return remember(hitsId(artist), KEEP.hits, async () => {
    const all = await ask(source, async () => providerOf(source).getHits?.(sourceId, ASKED_FOR));
    const hits = own(all);
    // Somebody with few songs has few of them everywhere.
    const isMissing = hits.length < FEWEST_HITS && (all?.length ?? 0) > HITS;
    if (isMissing && source !== deezer.id && isSourceEnabled(deezer.id)) {
      const names = new Set(hits.map(({ title }) => songName(title)));
      const others = own(await deezerHits(name));
      hits.push(...others.filter(({ title }) => !names.has(songName(title))));
    }
    return hits.slice(0, HITS);
  });
}

async function deezerHits(name: string): Promise<Track[] | null> {
  const found = await ask('deezer', () => deezer.searchCollections('artist', name, { limit: 3 }));
  const artist = found?.find(({ title }) => isNamedLike(name, title));
  return artist ? ask('deezer', () => deezer.getHits(artist.sourceId, ASKED_FOR)) : null;
}

/** The same for an artist known by name. */
export async function hitsBy(name: string): Promise<Track[]> {
  const place = await findPlace(name);
  return place ? hitsOf({ ...place, name }) : [];
}

/** A picture of an artist. Only an ornament: without it the playlist is still good. */
export async function photoOf(name: string): Promise<string | undefined> {
  return (await findArtist(name).catch(() => null))?.artworkUrl;
}

/** Songs of a new album or single. */
export async function songsOf(release: Release): Promise<Track[]> {
  return (await ask(release.source, () => loadCollection(release)))?.tracks ?? [];
}

const LATEST = 5;

/** What an artist has released last, the newest first. */
export async function latestOf(name: string): Promise<Release[]> {
  const place = await findPlace(name);
  if (!place?.provider.getLatest) return [];
  const { source, sourceId, provider } = place;
  return remember(
    `latest:${source}:${sourceId}`,
    KEEP.latest,
    async () => (await ask(source, async () => provider.getLatest?.(sourceId, LATEST))) ?? [],
  );
}

/** What is played after one of the user's songs. */
export interface Radio {
  /** The song it has begun with. */
  seed: Track;
  tracks: Track[];
}

const RADIO = 'radio:';

export function radiosSince(days: number): Promise<Radio[]> {
  return answersSince<Radio>(RADIO, Date.now() - Math.min(days * DAY_MS, KEEP.radio));
}

/** YouTube guesses best what goes after a song. If it is out of reach, Deezer is asked. */
export async function radioOf(seed: Track, canAskYouTube: boolean): Promise<Radio> {
  return remember(`${RADIO}${seed.id}`, KEEP.radio, async () => {
    if (canAskYouTube && isSourceEnabled(youtube.id)) {
      const known = await ask('youtube', () => findOnYouTube(seed));
      const tracks = known && (await ask('youtube', () => youtube.getRadio(known)));
      if (tracks && tracks.length > 0) return { seed, tracks };
    }
    if (!isSourceEnabled(deezer.id)) return { seed, tracks: [] };
    return { seed, tracks: (await ask('deezer', () => deezerRadio(seed))) ?? [] };
  });
}

async function deezerRadio(seed: Track): Promise<Track[]> {
  if (seed.source === 'deezer') return deezer.getRadio(seed);
  const key = artistKey(seed.artist);
  const songs = await deezer.searchTracks(`${seed.artist} ${seed.title}`, { limit: 5 });
  const same = songs.find(({ artist }) => artistKey(artist) === key);
  return same ? deezer.getRadio(same) : [];
}
