import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { artistKey } from '@/providers/matching';
import { ProviderError, type Release, type Track } from '@/providers/types';
import type { Kin } from '@/services/taste/engine';

import { migrate, openDatabase } from './database';

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  saved: new Map<string, unknown>(),
  /** What services were asked about. */
  asked: [] as string[],
  isOffline: false,
  /** When everybody has released something, and what. */
  date: '',
  news: ['Brand new'],
}));
vi.mock('@/db/client', () => ({
  get db() {
    return state.db;
  },
}));
vi.mock('@/store/storage', () => ({
  readJson: (key: string) => state.saved.get(key) ?? null,
  writeJson: (key: string, value: unknown) => void state.saved.set(key, value),
}));
vi.mock('@/store/settings', () => ({ isSourceEnabled: () => true }));
vi.mock('@/services/showcase', () => ({ LOCAL_CHART: {} }));
vi.mock('@/services/collections', () => ({
  fetchCollection: async () => ({ tracks: [song('Famous', 'Everywhere')] }),
}));

const ROCK = Array.from({ length: 40 }, (_, i) => `Rock ${i}`);
const RAP = Array.from({ length: 40 }, (_, i) => `Rap ${i}`);
const kindOf = (name: string) => (name.startsWith('Rock') ? ROCK : RAP);
const kin = (name: string): Kin => ({
  key: artistKey(name),
  name,
  genres: [],
  source: 'yandex',
  sourceId: name,
  artworkUrl: `photo of ${name}`,
});

/** Services, as they would answer: everybody of one kind of music is near everybody else there. */
vi.mock('@/services/taste/advice', () => {
  const kept = new Map<string, unknown>();
  const ask = <T>(id: string, answer: T): Promise<T> => {
    if (state.isOffline) return Promise.reject(new ProviderError('network', 'yandex', 'No connection'));
    if (!kept.has(id)) state.asked.push(id);
    kept.set(id, answer);
    return Promise.resolve(answer);
  };
  return {
    forget: () => kept.clear(),
    kinOfArtist: (name: string) => ask(`kin ${name}`, kindOf(name).map(kin)),
    knownHits: async (artist: Kin) => (kept.get(`hits ${artist.name}`) as Track[] | undefined) ?? null,
    hitsOf: ({ name }: Kin) => ask(`hits ${name}`, [song(name, 'Hit'), song(name, 'Other hit')]),
    hitsBy: (name: string) =>
      ask(
        `best of ${name}`,
        Array.from({ length: 8 }, (_, i) => song(name, `Best ${i}`)),
      ),
    radiosSince: async () => [...kept].flatMap(([id, answer]) => (id.startsWith('radio') ? answer : [])),
    radioOf: (seed: Track) =>
      ask(`radio ${seed.id}`, {
        seed,
        tracks: [
          song('Famous', 'Everywhere'),
          ...kindOf(seed.artist).map((name) => song(name, `After ${seed.title}`)),
        ],
      }),
    photoOf: async (name: string) => `photo of ${name}`,
    latestOf: (name: string): Promise<Release[]> =>
      ask(`latest ${name}`, [
        { source: 'yandex', kind: 'album', sourceId: name, title: name, type: 'album', date: state.date },
      ] as Release[]),
    songsOf: async ({ title }: Release) => state.news.map((name) => song(title, name)),
  };
});

function song(artist: string, title: string): Track {
  const sourceId = `${artist}/${title}`;
  return { id: `yandex:${sourceId}`, source: 'yandex', sourceId, title, artist, durationMs: 200_000 };
}

const library = await import('@/db/library');
const taste = await import('@/db/taste');
const { refreshMixes, remakeMixes } = await import('@/services/taste/mixes');
const advice = (await import('@/services/taste/advice')) as unknown as { forget: () => void };

const DAY = 86_400_000;
/** A Wednesday, at noon. */
const WEDNESDAY = new Date(2026, 11, 23, 12).getTime();

async function made(): Promise<
  Record<string, { names: string[]; tracks: Track[]; artworkUrl: string | null }>
> {
  const all = await taste.allMixes();
  const entries = await Promise.all(
    all.map(async (mix) => [mix.id, { ...mix, tracks: await taste.tracksOfMix(mix.id) }] as const),
  );
  return Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
}

const ids = (tracks: readonly Track[] = []) => tracks.map(({ id }) => id);

describe('playlists for the user', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ now: WEDNESDAY, toFake: ['Date'] });
    const { sqlite, db } = openDatabase();
    migrate(sqlite);
    state.db = db;
    state.saved.clear();
    state.asked.length = 0;
    state.isOffline = false;
    state.date = '2026-12-20';
    state.news = ['Brand new'];
    advice.forget();
    const liked = [...ROCK.slice(0, 6), ...RAP.slice(0, 4)].flatMap((name) =>
      Array.from({ length: 5 }, (_, i) => song(name, `Loved ${i}`)),
    );
    await library.setLiked(liked, true);
  });
  afterEach(() => void vi.useRealTimers());

  it('a week full of strangers, a mix for each kind of music, and news', async () => {
    await refreshMixes();
    const { week, news, ...rest } = await made();
    expect(Object.keys(rest)).toEqual(['day.1', 'day.2']);

    expect(week!.tracks).toHaveLength(30);
    const own = new Set([...ROCK.slice(0, 6), ...RAP.slice(0, 4)]);
    const strangers = week!.tracks.filter(({ artist }) => !own.has(artist));
    expect(strangers.length).toBeGreaterThanOrEqual(23);
    expect(new Set(week!.tracks.map(({ artist }) => artist)).size).toBe(30);
    // What everybody hears everywhere is no discovery.
    expect(week!.tracks.map(({ artist }) => artist)).not.toContain('Famous');
    expect(week!.tracks.some(({ title }) => title.startsWith('Loved'))).toBe(false);
    expect(week!.names).toHaveLength(4);
    expect(week!.artworkUrl).toMatch(/^photo of/);

    for (const [id, kind] of [
      ['day.1', 'Rock'],
      ['day.2', 'Rap'],
    ] as const) {
      const { tracks, names, artworkUrl } = rest[id]!;
      expect(names.every((name) => name.startsWith(kind))).toBe(true);
      expect(artworkUrl).toBe(`photo of ${names[0]}`);
      expect(tracks[0]?.title).toMatch(/^Loved/);
      expect(ids(tracks).filter((track) => ids(week!.tracks).includes(track))).toEqual([]);
    }
    expect(news!.tracks.map(({ title }) => title)).toContain('Brand new');
    expect(news!.tracks).toHaveLength(10);
  });

  it('nothing is made twice a day; tomorrow the mixes change and the week stays', async () => {
    await refreshMixes();
    const before = await made();
    state.asked.length = 0;
    await refreshMixes();
    expect(state.asked).toEqual([]);

    vi.setSystemTime(WEDNESDAY + DAY);
    await refreshMixes();
    const after = await made();
    expect(ids(after.week?.tracks)).toEqual(ids(before.week?.tracks));
    expect(ids(after['day.1']?.tracks)).not.toEqual(ids(before['day.1']?.tracks));
    // Only a little is asked anew, everything else is known.
    expect(state.asked.length).toBeLessThan(20);
    expect(state.asked.some((id) => id.startsWith('radio'))).toBe(true);
  });

  it('on Monday comes a new week without a single song of the last one', async () => {
    await refreshMixes();
    const before = await made();
    vi.setSystemTime(WEDNESDAY + 5 * DAY);
    await refreshMixes();
    const after = await made();
    expect(ids(after['week.2026-12-21']?.tracks)).toEqual(ids(before.week?.tracks));
    const songs = ids(after.week?.tracks);
    expect(songs.length).toBeGreaterThan(15);
    expect(songs.filter((id) => ids(before.week?.tracks).includes(id))).toEqual([]);
  });

  it('whoever is not wanted never comes', async () => {
    await taste.saveOpinion({
      id: `artist:${artistKey('Rock 9')}`,
      verdict: 'never',
      name: 'Rock 9',
      artworkUrl: null,
    });
    await taste.saveOpinion({
      id: `artist:${artistKey('Rock 1')}`,
      verdict: 'never',
      name: 'Rock 1',
      artworkUrl: null,
    });
    await refreshMixes();
    const artists = Object.values(await made()).flatMap(({ tracks }) => tracks.map(({ artist }) => artist));
    expect(artists).toContain('Rock 2');
    expect(artists).not.toContain('Rock 9');
    expect(artists).not.toContain('Rock 1');
  });

  it('a few artists chosen by hand are enough to begin with', async () => {
    const { sqlite, db } = openDatabase();
    migrate(sqlite);
    state.db = db;
    await refreshMixes();
    expect(await made()).toEqual({});
    for (const name of ['Rock 1', 'Rock 2', 'Rap 1']) {
      await taste.saveOpinion({ id: `artist:${artistKey(name)}`, verdict: 'more', name, artworkUrl: null });
    }
    await refreshMixes();
    const { week, ...rest } = await made();
    expect(week?.tracks.length).toBeGreaterThan(20);
    expect(Object.keys(rest)).toContain('day.1');
    // Whoever they have named is there, and leads to the others.
    const { tracks, names } = rest['day.1']!;
    expect(tracks[0]?.title).toMatch(/^Best/);
    expect(names).toContain(tracks[0]?.artist);
    const best = tracks.filter(({ title }) => title.startsWith('Best'));
    expect(best.length).toBeGreaterThan(5);
    expect(best.length).toBeLessThan(tracks.length / 2);
    expect(new Set(ids(tracks)).size).toBe(tracks.length);
    expect(state.asked.some((id) => /^radio .*Best/.test(id))).toBe(true);
    // The best known songs of somebody they love are no discovery.
    expect(week?.tracks.some(({ title }) => title.startsWith('Best'))).toBe(false);
  });

  it('a library speaks for itself, and hits do not push its songs away', async () => {
    await taste.saveOpinion({
      id: `artist:${artistKey('Rock 1')}`,
      verdict: 'more',
      name: 'Rock 1',
      artworkUrl: null,
    });
    await library.setLiked([song('Rock 1', 'Loved 5')], true);
    await refreshMixes();
    expect(state.asked).not.toContain('best of Rock 1');
  });

  it('an old recording or a talk about an album is no news', async () => {
    state.news = ['Brand new', 'Brand new (2026 Remaster)', 'Brand new (Commentary)', 'Intro'];
    await refreshMixes();
    const titles = new Set((await made()).news?.tracks.map(({ title }) => title));
    expect([...titles]).toEqual(['Brand new']);
    state.news = ['Intro'];
    await remakeMixes();
    expect((await made()).news).toBeUndefined();
  });

  it('without a connection it waits, and what the library knows is made at once', async () => {
    state.isOffline = true;
    await library.setLiked(
      Array.from({ length: 120 }, (_, i) => song(`Rock ${i % 6}`, `Old ${i}`)),
      true,
    );
    await refreshMixes();
    expect(Object.keys(await made())).toEqual(['forgotten']);
    state.isOffline = false;
    await refreshMixes();
    expect(Object.keys(await made())).toEqual(['forgotten']);
    vi.setSystemTime(WEDNESDAY + 11 * 60_000);
    await refreshMixes();
    expect(Object.keys(await made())).toContain('week');
  });

  it('a library that has just been brought changes everything at once', async () => {
    // The user looks on, so the failure of a moment ago does not matter.
    await remakeMixes();
    const before = await made();
    await library.setLiked(
      Array.from({ length: 60 }, (_, i) => song(`Rap ${i % 12}`, `Imported ${i}`)),
      true,
    );
    await refreshMixes();
    const after = await made();
    expect(ids(after.week?.tracks)).not.toEqual(ids(before.week?.tracks));
    expect(after['day.1']?.names[0]).toMatch(/^Rap/);
    // The week made an hour ago was no real week.
    expect(Object.keys(after).filter((id) => id.startsWith('week.'))).toEqual([]);
  });
});
