import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProviderError, type Track } from '@/providers/types';

const state = vi.hoisted(() => ({
  saved: new Map<string, unknown>(),
  asked: [] as string[],
  /** What the services answer. An error is thrown. */
  answers: {} as Record<string, unknown>,
  waits: [] as number[],
}));

vi.mock('@/lib/wait', () => ({ wait: async (ms: number) => void state.waits.push(ms) }));
vi.mock('@/db/taste', () => ({
  savedAdvice: async (id: string) => state.saved.get(id) ?? null,
  saveAdvice: async (id: string, answer: unknown) => void state.saved.set(id, answer),
  answersSince: async () => [],
}));
vi.mock('@/store/settings', () => ({ isSourceEnabled: () => true }));
vi.mock('@/services/collections', () => ({}));
vi.mock('@/services/player/resolver', () => ({ findOnYouTube: () => answer('youtube song') }));
vi.mock('@/services/artists', () => ({
  savedArtist: () => null,
  findArtist: async (name: string) => ({ source: 'yandex', sourceId: name, title: name }),
}));
vi.mock('@/providers/registry', () => {
  const yandex = {
    id: 'yandex',
    getHits: (id: string) => answer(`yandex hits ${id}`),
    getSimilarArtists: (id: string) => answer(`yandex kin ${id}`),
  };
  const deezer = {
    id: 'deezer',
    searchCollections: () => answer('deezer artists'),
    searchTracks: async () => [],
    getHits: (id: string) => answer(`deezer hits ${id}`),
  };
  const youtube = { id: 'youtube', getRadio: () => answer('youtube radio') };
  return { yandex, deezer, youtube, providerOf: (id: string) => ({ yandex, deezer, youtube })[id] };
});

/** Takes a moment, like a real one. */
async function answer(question: string): Promise<unknown> {
  state.asked.push(question);
  await Promise.resolve();
  const found = state.answers[question];
  const next = Array.isArray(found) && found[0] instanceof Error ? found.shift() : found;
  if (next instanceof Error) throw next;
  return next ?? [];
}

const song = (artist: string, title: string): Track => ({
  id: `yandex:${artist}/${title}`,
  source: 'yandex',
  sourceId: `${artist}/${title}`,
  artist,
  title,
  durationMs: 200_000,
});
const songs = (artist: string, count: number, name = 'Song') =>
  Array.from({ length: count }, (_, i) => song(artist, `${name} ${i}`));
const titles = (tracks: readonly Track[]) => tracks.map(({ title }) => title);

const { hitsBy, hitsOf, kinOfArtist, radioOf } = await import('@/services/taste/advice');

describe('questions about taste', () => {
  beforeEach(() => {
    state.saved.clear();
    state.asked = [];
    state.answers = {};
    state.waits = [];
  });

  it('hits are songs of the artist, not those where they are a guest', async () => {
    state.answers['yandex hits Star'] = [...songs('Friend, Star', 9, 'Guest'), ...songs('Star, Friend', 11)];
    expect(titles(await hitsBy('Star'))).toEqual(titles(songs('Star', 8)));
    expect(state.asked).toEqual(['yandex hits Star']);
  });

  it('what one service does not have is asked of another', async () => {
    state.answers['yandex hits Star'] = [...songs('Friend, Star', 18, 'Guest'), song('Star', 'Song 1')];
    state.answers['deezer artists'] = [
      { title: 'Star Wars', sourceId: '1' },
      { title: 'STAR', sourceId: '2' },
    ];
    state.answers['deezer hits 2'] = songs('Star', 3);
    expect(titles(await hitsBy('Star'))).toEqual(['Song 1', 'Song 0', 'Song 2']);
  });

  it('somebody with three songs is not looked for anywhere else', async () => {
    state.answers['yandex hits Small'] = songs('Small', 3);
    expect(await hitsBy('Small')).toHaveLength(3);
    expect(state.asked).toEqual(['yandex hits Small']);
  });

  it('nothing is asked twice, neither later nor at the same time', async () => {
    state.answers['yandex hits A'] = songs('A', 5);
    const artist = { source: 'yandex' as const, sourceId: 'A', name: 'A' };
    const [one, other] = await Promise.all([hitsOf(artist), hitsOf(artist)]);
    expect(one).toEqual(other);
    await hitsOf(artist);
    expect(state.asked).toEqual(['yandex hits A']);
  });

  it('a busy service is asked again after a while, and in the end left alone', async () => {
    const busy = () => new ProviderError('unavailable', 'yandex', 'Too many requests', 429);
    state.answers['yandex kin A'] = [busy(), { source: 'yandex', sourceId: 'b', name: 'B' }];
    expect((await kinOfArtist('A')).map(({ key }) => key)).toEqual(['b']);
    expect(state.waits.some((ms) => ms >= 20_000)).toBe(true);
    state.answers['yandex kin C'] = [busy(), busy(), busy(), busy()];
    await expect(kinOfArtist('C')).rejects.toMatchObject({ status: 429 });
    expect(state.saved.has('kin:yandex:C')).toBe(false);
  });

  it('a lost connection is an error, a song nobody knows is not', async () => {
    state.answers['yandex kin A'] = new ProviderError('network', 'yandex', 'No connection');
    await expect(kinOfArtist('A')).rejects.toMatchObject({ code: 'network' });
    // The next question does not suffer from it.
    state.answers['yandex kin A'] = [{ source: 'yandex', sourceId: 'b', name: 'B' }];
    expect(await kinOfArtist('A')).toHaveLength(1);
    state.answers['youtube song'] = new ProviderError('not_found', 'youtube', 'No such song');
    expect((await radioOf(song('A', 'Rare'), true)).tracks).toEqual([]);
  });
});
