import { beforeEach, describe, expect, it, vi } from 'vitest';

import { artistKey } from '@/providers/matching';
import { ProviderError, type Track } from '@/providers/types';
import type { Kin } from '@/services/taste/engine';

const state = vi.hoisted(() => ({
  asked: [] as string[],
  kept: new Map<string, unknown>(),
  isOffline: false,
  never: new Set<string>(),
  skipped: new Set<string>(),
  pool: null as unknown,
}));

vi.mock('@/db/library', () => ({
  tasteOf: async () => ({
    artists: new Set(),
    unwanted: new Set(),
    heard: new Set(),
    skipped: state.skipped,
  }),
}));
vi.mock('@/db/taste', () => ({
  allOpinions: async () => [...state.never].map((id) => ({ id, verdict: 'never' })),
  careByArtist: async () => [],
  titlesBy: async () => [],
}));
vi.mock('@/store/settings', () => ({ isSourceEnabled: () => true }));
vi.mock('@/services/showcase', () => ({ LOCAL_CHART: {} }));
vi.mock('@/services/collections', () => ({
  loadCollection: async () => ({ tracks: [song('Star', 'Everywhere'), song('Other star', 'Everybody')] }),
}));
vi.mock('@/services/taste/pool', () => ({ loadPool: async () => state.pool }));

const NAMES = Array.from({ length: 40 }, (_, i) => `Artist ${i}`);

vi.mock('@/services/taste/advice', () => {
  const ask = async <T>(id: string, answer: T): Promise<T> => {
    if (state.isOffline) throw new ProviderError('network', 'yandex', 'No connection');
    if (!state.kept.has(id)) state.asked.push(id);
    state.kept.set(id, answer);
    return answer;
  };
  return {
    kinOfArtist: (name: string) =>
      ask(
        `kin ${name}`,
        NAMES.filter((other) => other !== name).map((other): Kin => ({
          key: artistKey(other),
          name: other,
          genres: [],
          source: 'yandex',
          sourceId: other,
        })),
      ),
    hitsOf: ({ name }: Kin) => ask(`hits ${name}`, [song(name, `Hit of ${name}`)]),
    radiosSince: async () => [...state.kept].flatMap(([id, one]) => (id.startsWith('radio') ? one : [])),
    radioOf: (seed: Track) =>
      ask(`radio ${seed.id}`, {
        seed,
        tracks: NAMES.map((name) => song(name, `${name} after ${seed.title}`)),
      }),
  };
});

function song(artist: string, title: string): Track {
  const sourceId = `${artist}/${title}`;
  return { id: `yandex:${sourceId}`, source: 'yandex', sourceId, title, artist, durationMs: 200_000 };
}

const { songsFor } = await import('@/services/taste/suggest');

/** Fifteen songs by five artists. */
const LIST = Array.from({ length: 15 }, (_, i) => song(`Artist ${i % 5}`, `Number ${i}`));
const IN_LIST = new Set(LIST.map(({ artist }) => artist));

describe('songs for a playlist', () => {
  beforeEach(() => {
    state.asked.length = 0;
    state.kept.clear();
    state.isOffline = false;
    state.never.clear();
    state.skipped.clear();
    state.pool = null;
  });

  it('are new for it, each by another artist, and some by those who are already there', async () => {
    const found = await songsFor(LIST);
    expect(found).toHaveLength(24);
    expect(new Set(found.map(({ artist }) => artist)).size).toBe(24);
    const same = found.filter(({ artist }) => IN_LIST.has(artist)).length;
    expect(same).toBeGreaterThanOrEqual(3);
    expect(same).toBeLessThanOrEqual(8);
    const known = new Set(LIST.map(({ id }) => id));
    expect(found.some(({ id }) => known.has(id))).toBe(false);
  });

  it('cost a dozen of questions, and nothing the second time', async () => {
    const found = await songsFor(LIST);
    expect(state.asked.length).toBeLessThanOrEqual(12);
    state.asked.length = 0;
    expect(await songsFor(LIST)).toEqual(found);
    expect(state.asked).toEqual([]);
  });

  it('are other ones when the user asks for more', async () => {
    const first = await songsFor(LIST);
    const more = await songsFor(LIST, 1, first);
    const known = new Set(first.map(({ id }) => id));
    expect(more.length).toBeGreaterThan(12);
    expect(more.some(({ id }) => known.has(id))).toBe(false);
  });

  it('respect what the user does not want', async () => {
    const usual = await songsFor(LIST);
    state.never.add(`artist:${artistKey(usual[0]!.artist)}`);
    state.skipped.add(usual[1]!.id);
    const found = await songsFor(LIST);
    expect(found.map(({ artist }) => artist)).not.toContain(usual[0]!.artist);
    expect(found.map(({ id }) => id)).not.toContain(usual[1]!.id);
  });

  it('for an empty playlist come from what is kept for the user, or from the chart', async () => {
    expect((await songsFor([])).map(({ title }) => title)).toEqual(['Everywhere', 'Everybody']);
    state.pool = {
      places: {},
      circles: [{ weight: 1, own: [], found: [{ track: song('Mine', 'My song') }] }],
    };
    expect((await songsFor([])).map(({ title }) => title)).toEqual(['My song']);
  });

  it('tell when nobody can be asked', async () => {
    state.isOffline = true;
    await expect(songsFor(LIST)).rejects.toThrow('No connection');
  });
});
