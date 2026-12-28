import { tasteOf, type Taste } from '@/db/library';
import { isAbortError } from '@/lib/http';
import { wait } from '@/lib/wait';
import {
  artistKey,
  blendTracks,
  isSameSong,
  namesInside,
  songName,
  splitArtists,
  versionsOf,
  type Answer,
} from '@/providers/matching';
import { providers } from '@/providers/registry';
import { findMatches } from '@/providers/SourceResolver';
import type { IMusicProvider, SourceId, Track } from '@/providers/types';
import { isRefusedBy, refusals } from '@/services/taste/portrait';
import { isSourceEnabled } from '@/store/settings';

/** Services asked about any song. The song's own service is always asked as well. */
const ADVISERS: Partial<Record<SourceId, number>> = { youtube: 1, yandex: 1, deezer: 0.6 };
const BATCH = 25;
/** When one service has answered, the others are not waited for any longer than this. */
const PATIENCE_MS = 2500;
/** So many songs in a row are by different artists. */
const ARTIST_REST = 3;
const SONGS_PER_ARTIST = 3;

/**
 * What to play after the given songs. Several services are asked, and what they agree on
 * goes first. Songs from `avoid` never come back, not even as a remix or another upload.
 */
export async function similarTracks(
  seeds: readonly Track[],
  avoid: readonly Track[] = [],
  signal?: AbortSignal,
): Promise<Track[]> {
  const asked = seeds.flatMap((seed, order) =>
    providers
      .filter(({ id, getRadio }) => getRadio && isSourceEnabled(id) && (ADVISERS[id] || id === seed.source))
      .map(async (provider): Promise<Answer> => {
        const known = await counterpart(provider, seed, signal);
        const tracks = (known && (await provider.getRadio?.(known, signal))) ?? [];
        return { tracks, weight: (ADVISERS[provider.id] ?? 0.5) / (order + 1) };
      }),
  );
  const results = await soonest(asked);
  const answers = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
  const failure = results.find((result) => result.status === 'rejected');
  if (failure && (isAbortError(failure.reason) || answers.every(({ tracks }) => tracks.length === 0))) {
    throw failure.reason;
  }
  const [taste, never] = await Promise.all([tasteOf(), refusals()]);
  return mixRadio(seeds, answers, avoid, taste, { isRefused: isRefusedBy(never) });
}

/** All the answers, or those that have come in time: one slow service must not hold up the music. */
function soonest(asked: readonly Promise<Answer>[]): Promise<PromiseSettledResult<Answer>[]> {
  const settled: PromiseSettledResult<Answer>[] = [];
  return new Promise((resolve) => {
    if (asked.length === 0) resolve(settled);
    let isHurrying = false;
    const add = (result: PromiseSettledResult<Answer>) => {
      settled.push(result);
      if (settled.length === asked.length) return resolve([...settled]);
      if (isHurrying || result.status === 'rejected' || result.value.tracks.length === 0) return;
      isHurrying = true;
      void wait(PATIENCE_MS).then(() => resolve([...settled]));
    };
    for (const one of asked)
      one.then(
        (value) => add({ status: 'fulfilled', value }),
        (reason: unknown) => add({ status: 'rejected', reason }),
      );
  });
}

/** The same song on another service, or for a fan-made version the song it was made of. */
async function counterpart(
  provider: IMusicProvider,
  track: Track,
  signal?: AbortSignal,
): Promise<Track | undefined> {
  if (track.source === provider.id) return track;
  const [match] = await findMatches(provider, track, signal);
  if (match) return match.track;
  for (const name of namesInside(track.title).slice(0, 3)) {
    const found = await provider.searchTracks(name, { limit: 10, signal });
    const song = found.find(({ title }) => songName(title) === songName(name));
    if (song) return song;
  }
  return undefined;
}

interface MixOptions {
  random?: () => number;
  /** Lets in remixes and slowed songs too: for some music they are the point. */
  isAnyVersion?: boolean;
  isRefused?: (track: Track) => boolean;
}

export function mixRadio(
  seeds: readonly Track[],
  answers: readonly Answer[],
  avoid: readonly Track[],
  taste: Taste,
  { random = Math.random, isAnyVersion = false, isRefused = () => false }: MixOptions = {},
): Track[] {
  const keysOf = (track: Track) => splitArtists(track.artist).map(artistKey);

  // An artist recommended by two services is certainly from the same world.
  const advisers = new Map<string, Set<Answer>>();
  for (const answer of answers) {
    for (const key of answer.tracks.flatMap(keysOf)) {
      advisers.set(key, (advisers.get(key) ?? new Set()).add(answer));
    }
  }
  const ranked = blendTracks(answers, {
    head: 20,
    rate: (track) => {
      const artists = keysOf(track);
      return (
        (artists.some((key) => (advisers.get(key)?.size ?? 0) > 1) ? 2 : 1) *
        (artists.some((key) => taste.artists.has(key)) ? 1.3 : 1) *
        (artists.some((key) => taste.unwanted.has(key)) ? 0.15 : 1) *
        (taste.heard.has(track.id) ? 0.3 : 1) *
        (0.8 + random() * 0.4)
      );
    },
  });

  const played = [...avoid, ...seeds].map(({ title }) => songName(title));
  const versions = new Set(seeds.flatMap(({ title }) => versionsOf(title)));
  const waiting = ranked
    .filter((track) => !isRefused(track))
    .filter(
      ({ id, title, durationMs }) =>
        !taste.skipped.has(id) &&
        (isAnyVersion || versionsOf(title).every((version) => versions.has(version))) &&
        // Neither jingles nor hour-long mixes.
        (durationMs === 0 || (durationMs > 60_000 && durationMs < 720_000)),
    )
    .map((track) => ({ track, name: songName(track.title), artists: keysOf(track) }));

  const queue: Track[] = [];
  const recent = seeds.slice(0, 1).map(keysOf);
  const count = new Map<string, number>();
  while (queue.length < BATCH && waiting.length > 0) {
    const resting = new Set(recent.slice(-ARTIST_REST).flat());
    const fresh = waiting.findIndex(({ artists }) => !artists.some((key) => resting.has(key)));
    const [next] = waiting.splice(Math.max(0, fresh), 1);
    if (!next || played.some((name) => isSameSong(name, next.name))) continue;
    if (next.artists.some((key) => (count.get(key) ?? 0) >= SONGS_PER_ARTIST)) continue;
    for (const key of next.artists) count.set(key, (count.get(key) ?? 0) + 1);
    played.push(next.name);
    recent.push(next.artists);
    queue.push(next.track);
  }
  return queue;
}
