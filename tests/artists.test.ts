import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ArtistProfile, CollectionSummary, Track } from '@/providers/types';

const state = vi.hoisted(() => ({ library: [] as string[], asked: [] as string[] }));

vi.mock('@/db/taste', () => ({ titlesOf: async () => state.library }));
vi.mock('@/store/settings', () => ({ isSourceEnabled: () => true }));

/** The well known one comes first, as the service would put them. */
const FACES: Record<string, string[]> = {
  known: ['The Rat', 'Fucboii'],
  small: ['Nobody has heard it'],
  meant: ['Бургер', 'Юморист (Live)'],
};
const artist = (sourceId: string, title: string): CollectionSummary => ({
  source: 'yandex',
  kind: 'artist',
  sourceId,
  title,
});

const rare = (id: string, artist: string) => ({ id, source: 'youtube', title: id, artist }) as Track;

vi.mock('@/providers/registry', () => {
  const youtube = {
    id: 'youtube',
    searchTracks: async () => [
      rare('One', 'Rare Voice'),
      rare('Two', 'Somebody'),
      rare('Three', 'X, Rare Voice'),
    ],
  };
  const silent = { searchTracks: async () => [] };
  const broken = { searchTracks: async () => Promise.reject(new Error('offline')) };
  const yandex = {
    id: 'yandex',
    searchCollections: async (_: string, query: string) => {
      state.asked.push(`who ${query}`);
      if (query === 'Alone') return [artist('alone', 'Alone'), artist('other', 'Alone Again')];
      return query === 'FACE'
        ? [...Object.keys(FACES).map((id) => artist(id, 'Face')), artist('x', 'Facebook')]
        : [];
    },
    getHits: async (id: string) => {
      state.asked.push(`songs of ${id}`);
      return (FACES[id] ?? []).map((title) => ({ title }) as Track);
    },
  };
  const deezer = { id: 'deezer', searchCollections: async () => [] };
  const others: Record<string, unknown> = { youtube, local: silent, soundcloud: broken, audius: silent };
  return { yandex, deezer, providerOf: (id: string) => others[id] ?? yandex };
});

const { artistQuery, findArtist, rememberArtist, savedArtist } = await import('@/services/artists');
const { cache } = await import('@/lib/cache');
const { artistKey } = await import('@/providers/matching');

const forget = (name: string) => cache.set(`who.${artistKey(name)}`, '', -1);

describe('findArtist', () => {
  beforeEach(() => {
    state.library = [];
    state.asked = [];
    ['FACE', 'Alone'].forEach(forget);
  });

  it('asks nothing more when there is only one artist of this name', async () => {
    state.library = ['Something'];
    expect((await findArtist('Alone'))?.sourceId).toBe('alone');
    expect(state.asked).toEqual(['who Alone']);
  });

  it('finds the one whose songs are in the library', async () => {
    state.library = ['Юморист', 'Another'];
    expect((await findArtist('FACE'))?.sourceId).toBe('meant');
    expect(savedArtist('Face')?.sourceId).toBe('meant');
  });

  it('believes the song from which the user has come', async () => {
    expect((await findArtist('FACE', undefined, 'Бургер'))?.sourceId).toBe('meant');
  });

  it('takes the best known one if nothing tells them apart', async () => {
    expect((await findArtist('FACE'))?.sourceId).toBe('known');
    forget('FACE');
    state.library = ['A rare song'];
    expect((await findArtist('FACE'))?.sourceId).toBe('known');
  });

  it('does not guess about somebody the user has pointed at', async () => {
    rememberArtist('FACE', artist('small', 'Face'));
    expect((await findArtist('face'))?.sourceId).toBe('small');
    expect(state.asked).toEqual([]);
  });

  it('knows when there is nobody', async () => {
    expect(await findArtist('Nobody')).toBeNull();
  });
});

describe('the page of an artist whom no catalog knows', () => {
  const load = (name: string) => {
    const { queryFn } = artistQuery({ name });
    return (queryFn as (context: { signal: AbortSignal }) => Promise<ArtistProfile>)({
      signal: new AbortController().signal,
    });
  };

  it('shows their songs', async () => {
    const page = await load('rare voice');
    expect(page.tracks.map(({ title }) => title)).toEqual(['One', 'Three']);
    expect(page.sourceId).toBe('');
  });

  it('says why there are none', async () => {
    await expect(load('Another')).rejects.toThrow('offline');
  });
});
