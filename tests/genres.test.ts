import { beforeEach, describe, expect, it, vi } from 'vitest';

import { artistKey } from '@/providers/matching';
import type { CollectionSummary } from '@/providers/types';
import type { Kin, Loved } from '@/services/taste/engine';

const state = vi.hoisted(() => ({
  saved: new Map<string, unknown>(),
  asked: [] as string[],
  isOffline: false,
}));
vi.mock('@/store/storage', () => ({
  readJson: (key: string) => state.saved.get(key) ?? null,
  writeJson: (key: string, value: unknown) => void state.saved.set(key, value),
}));
vi.mock('@/providers/registry', () => ({
  yandex: {
    getTagPlaylists: async (tag: string): Promise<CollectionSummary[]> => {
      state.asked.push(tag);
      if (state.isOffline) throw new Error('No connection');
      return Array.from({ length: 40 }, (_, place) => ({
        source: 'yandex',
        kind: 'playlist',
        sourceId: `${tag} ${place}`,
        title: `${tag} ${place}`,
        artworkUrl: place === 1 ? undefined : 'cover',
      }));
    },
  },
}));
vi.mock('@/services/collections', () => ({ fetchCollection: vi.fn() }));
vi.mock('@/services/player/similar', () => ({ mixRadio: vi.fn() }));
vi.mock('@/db/library', () => ({ tasteOf: vi.fn() }));
vi.mock('@/db/taste', () => ({ allOpinions: vi.fn(), careByArtist: vi.fn() }));

const { genresOf, saveGenres, useGenres } = await import('@/services/taste/genres');
const { moodGroups, playlistsOfDay } = await import('@/services/moods');
const { closenessTo } = await import('@/services/taste/portrait');
const { queryClient } = await import('@/lib/queryClient');

const loved = (name: string, weight = 1): Loved => ({ key: artistKey(name), name, weight });
const near = (...genres: string[][]): Kin[] =>
  genres.map((words, i) => ({
    key: `kin ${i}`,
    name: `Kin ${i}`,
    genres: words,
    source: 'yandex',
    sourceId: String(i),
  }));
const kinOf = (all: Record<string, Kin[]>) =>
  new Map(Object.entries(all).map(([name, kin]) => [artistKey(name), kin]));

describe('genres of the user', () => {
  it('come from those who are put next to their artists, the most of them first', () => {
    const all = kinOf({
      Rapper: near(['rusrap'], ['rap', 'rusrap'], ['foreignrap', 'pop']),
      Singer: near(['ruspop'], ['pop', 'dance']),
    });
    expect(genresOf([loved('Rapper', 3), loved('Singer')], all)).toEqual(['rap', 'pop', 'dance']);
    expect(genresOf([loved('Rapper'), loved('Singer', 5)], all)).toEqual(['pop', 'dance', 'rap']);
  });

  it('do not include what is met once', () => {
    const all = kinOf({
      Band: near(...Array.from({ length: 30 }, () => ['metalcoregenre']), ['jazz']),
      Unknown: near(['something new'], []),
      Nobody: [],
    });
    expect(genresOf([loved('Band'), loved('Unknown'), loved('Nobody'), loved('Missing')], all)).toEqual([
      'metal',
    ]);
    expect(genresOf([], all)).toEqual([]);
  });

  it('stand before the others in the search', () => {
    const genres = (favourites: Parameters<typeof moodGroups>[0]) =>
      moodGroups(favourites).find(({ id }) => id === 'genre')?.moods ?? [];
    expect(genres(['metal', 'punk']).slice(0, 4)).toEqual(['metal', 'punk', 'rap', 'pop']);
    expect([...genres(['metal', 'punk'])].sort()).toEqual([...genres([])].sort());
  });

  it('are remembered', () => {
    saveGenres(['rap']);
    expect(useGenres.getState().genres).toEqual(['rap']);
    expect(state.saved.get('taste.genres')).toEqual(['rap']);
  });
});

describe('playlists of the day', () => {
  const NOON = new Date(2026, 11, 23, 12).getTime();
  const DAY = 86_400_000;
  beforeEach(() => {
    state.saved.clear();
    state.asked.length = 0;
    state.isOffline = false;
    queryClient.clear();
  });

  it('take turns by genre, do not change during the day and are asked for once', async () => {
    const items = await playlistsOfDay(['rap', 'rock'], NOON);
    expect(items).toHaveLength(12);
    expect(items.slice(0, 4).map(({ genre }) => genre)).toEqual(['rap', 'rock', 'rap', 'rock']);
    expect(items.every(({ artworkUrl }) => artworkUrl)).toBe(true);
    queryClient.clear();
    expect(await playlistsOfDay(['rap', 'rock'], NOON + 3_600_000)).toEqual(items);
    expect(state.asked).toHaveLength(2);
  });

  it('are other ones tomorrow and for another taste', async () => {
    const today = await playlistsOfDay(['rap'], NOON);
    const names = (items: typeof today) => items.map(({ title }) => title);
    expect(names(await playlistsOfDay(['rap'], NOON + DAY))).not.toEqual(names(today));
    expect((await playlistsOfDay(['rock'], NOON + DAY))[0]?.genre).toBe('rock');
  });

  it('stay from yesterday when there is no connection', async () => {
    const today = await playlistsOfDay(['rap'], NOON);
    state.isOffline = true;
    queryClient.clear();
    queryClient.setDefaultOptions({ queries: { retry: false } });
    expect(await playlistsOfDay(['rap'], NOON + DAY)).toEqual(today);
    state.saved.clear();
    await expect(playlistsOfDay(['rap'], NOON + DAY)).rejects.toThrow();
  });
});

describe('closeness of an artist', () => {
  it('grows with what they mean to the user, but only so far', () => {
    const familiar = new Map([
      [artistKey('MACAN'), { name: 'MACAN', care: 200, written: [] }],
      [artistKey('Jony'), { name: 'Jony', care: 3, written: [] }],
    ]);
    const closeness = (artist: string) => closenessTo({ familiar }, artist);
    expect(closeness('Somebody')).toBe(1);
    expect(closeness('JONY, Somebody')).toBeGreaterThan(1.1);
    expect(closeness('Macan, Jakone')).toBeGreaterThan(closeness('Jony'));
    expect(closeness('MACAN')).toBeLessThan(1.4);
  });
});
