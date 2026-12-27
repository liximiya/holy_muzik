import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ListeningKind } from '@/db/schema';
import { artistKey } from '@/providers/matching';
import type { Track } from '@/providers/types';

import { migrate, openDatabase } from './database';

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('@/db/client', () => ({
  get db() {
    return state.db;
  },
}));

const library = await import('@/db/library');
const taste = await import('@/db/taste');
const { drawPortrait } = await import('@/services/taste/portrait');

const DAY = 86_400_000;
const NOW = Date.now();
let sqlite: ReturnType<typeof openDatabase>['sqlite'];

function song(id: string, artist = `Artist ${id}`): Track {
  return { id: `yandex:${id}`, source: 'yandex', sourceId: id, title: `Song ${id}`, artist, durationMs: 1 };
}

function hear({ id }: Track, kind: ListeningKind, times: number, daysAgo = 1): void {
  const add = sqlite.prepare(
    'INSERT INTO history (track_id, played_at, listened_ms, kind) VALUES (?, ?, 1, ?)',
  );
  for (let i = 0; i < times; i++) add.run(id, NOW - daysAgo * DAY - i, kind);
}

describe('what a song means to the user', () => {
  beforeEach(() => {
    const opened = openDatabase();
    sqlite = opened.sqlite;
    state.db = opened.db;
    migrate(sqlite);
  });

  const careOf = async () =>
    Object.fromEntries((await taste.careByArtist(NOW)).map(({ artist, care }) => [artist, care]));

  it('a like, a playlist, a download and listening add up, an indifferent song means nothing', async () => {
    const [liked, kept, loaded, played, only] = ['l', 'k', 'd', 'p', 'o'].map((id) => song(id)) as Track[];
    await library.saveTracks([liked!, kept!, loaded!, played!, only!]);
    await library.setLiked([liked!], true);
    await library.createPlaylist('One', [kept!]);
    await library.createPlaylist('Two', [kept!]);
    await library.createPlaylist('Three', [kept!]);
    await library.rememberDownloads([loaded!]);
    hear(played!, 'chosen', 4);
    const care = await careOf();
    expect(care['Artist l']).toBeCloseTo(3, 1);
    expect(care['Artist k']).toBeCloseTo(1.8);
    expect(care['Artist d']).toBeCloseTo(0.8);
    expect(care['Artist p']).toBeCloseTo(2);
    expect(care['Artist o']).toBe(0);
  });

  it('listening fades with time, and the tenth time adds less than the first', async () => {
    const [today, once, long, often] = ['t', 'o', 'l', 'f'].map((id) => song(id)) as Track[];
    await library.saveTracks([today!, once!, long!, often!]);
    hear(today!, 'chosen', 3);
    hear(once!, 'chosen', 1);
    hear(long!, 'chosen', 3, 200);
    hear(often!, 'chosen', 30);
    const care = await careOf();
    expect(care['Artist t']).toBeGreaterThan(3 * care['Artist l']!);
    expect(care['Artist t']).toBeLessThan(3 * care['Artist o']!);
    expect(care['Artist f']).toBeLessThan(4);
  });

  it('what the app has offered says little, what was switched off speaks against it', async () => {
    const [heard, refused, mixed, loved] = ['h', 'r', 'm', 'v'].map((id) => song(id)) as Track[];
    await library.saveTracks([heard!, refused!, mixed!]);
    await library.setLiked([loved!], true);
    hear(heard!, 'offered', 3);
    hear(refused!, 'skipped', 2);
    hear(mixed!, 'offered', 1);
    hear(mixed!, 'skipped', 1);
    hear(loved!, 'skipped', 5);
    const care = await careOf();
    expect(care['Artist h']).toBeCloseTo(0.5);
    expect(care['Artist r']).toBe(0);
    expect(care['Artist m']).toBe(0);
    expect(care['Artist v']).toBeCloseTo(3, 1);
  });

  it('a song passed over is not offered for two months, a loved one only for a few days', async () => {
    const [fresh, old, loved, tired] = ['f', 'o', 'l', 't'].map((id) => song(id)) as Track[];
    await library.saveTracks([fresh!, old!]);
    await library.setLiked([loved!, tired!], true);
    hear(fresh!, 'skipped', 1, 30);
    hear(old!, 'skipped', 1, 70);
    hear(loved!, 'skipped', 1, 5);
    hear(tired!, 'skipped', 1, 1);
    const { skipped } = await library.tasteOf(NOW);
    expect([...skipped].sort()).toEqual([fresh!.id, tired!.id]);
  });

  it('newer likes weigh more, but the oldest one still counts', async () => {
    await library.setLiked(
      Array.from({ length: 1000 }, (_, place) => song(String(place), place < 500 ? 'New' : 'Old')),
      true,
    );
    const [first, second] = (await taste.careByArtist(NOW)).sort((a, b) => b.care - a.care);
    expect(first).toMatchObject({ artist: 'New', songs: 500 });
    expect(second).toMatchObject({ artist: 'Old', songs: 500 });
    expect(second!.care).toBeGreaterThan(500 * 0.9);
  });

  it('gives own songs of chosen artists, the dearest first, with the time they were heard', async () => {
    const [a, b, c, d] = [song('a', 'One'), song('b', 'One'), song('c', 'Two, One'), song('d', 'Other')];
    await library.saveTracks([a!, b!, c!, d!]);
    await library.setLiked([b!, d!], true);
    hear(a!, 'chosen', 2, 3);
    hear(a!, 'skipped', 1, 1);
    hear(c!, 'offered', 1, 5);
    const own = await taste.songsBy(['One', 'Two, One'], 100, NOW);
    expect(own.map(({ track }) => track.sourceId)).toEqual(['b', 'a', 'c']);
    expect(own.map(({ last }) => last && Math.round((NOW - last) / DAY))).toEqual([null, 3, 5]);
    expect(await taste.songsBy(['One', 'Two, One'], 1, NOW)).toHaveLength(1);
  });

  it('keeps opinions, mixes and answers of services', async () => {
    await taste.saveOpinion({ id: 'artist:x', verdict: 'more', name: 'X', artworkUrl: null });
    await taste.saveOpinion({ id: 'artist:x', verdict: 'never', name: 'X', artworkUrl: 'u' });
    // A search does not outweigh a word said outright.
    await taste.saveOpinion({ id: 'artist:x', verdict: 'sought', name: 'X', artworkUrl: null });
    expect(await taste.allOpinions()).toEqual([
      { id: 'artist:x', verdict: 'never', name: 'X', artworkUrl: 'u', saidAt: expect.any(Number) },
    ]);
    await taste.forgetOpinion('artist:x');
    expect(await taste.allOpinions()).toEqual([]);

    const mix = { id: 'week', madeAt: 5, names: ['A', 'B'], artworkUrl: null };
    await taste.saveMix(mix, [song('1')]);
    await taste.saveMix({ ...mix, madeAt: 6 }, [song('2'), song('3')]);
    expect(await taste.allMixes()).toEqual([{ ...mix, madeAt: 6 }]);
    expect((await taste.tracksOfMix('week')).map(({ sourceId }) => sourceId)).toEqual(['2', '3']);
    expect(await taste.tracksOfMix('day')).toEqual([]);
    await taste.forgetMixes(['week']);
    expect(await taste.allMixes()).toEqual([]);

    await taste.saveAdvice('kin:1', [1, 2]);
    expect(await taste.savedAdvice('kin:1', NOW - DAY)).toEqual([1, 2]);
    expect(await taste.savedAdvice('kin:1', Date.now() + DAY)).toBeNull();
    expect(await taste.savedAdvice('kin:2', 0)).toBeNull();
  });

  it('the guests of a song mean less, and a band among them stays whole', async () => {
    const together = song('1', 'Баста, Miyagi & Эндшпиль');
    await library.saveTracks([together]);
    await library.setLiked([together], true);
    const { familiar } = await drawPortrait(NOW);
    expect([...familiar.values()].map(({ name }) => name)).toEqual(['Баста', 'Miyagi & Эндшпиль']);
    const [main, guest] = [...familiar.values()].map(({ care }) => care);
    expect(guest! / main!).toBeCloseTo(0.35);
  });

  it('an artist found in the search is an interest, weaker than a chosen one, and it fades', async () => {
    const say = (name: string, verdict: 'more' | 'sought', daysAgo: number) =>
      taste.saveOpinion(
        { id: `artist:${artistKey(name)}`, verdict, name, artworkUrl: null },
        NOW - daysAgo * DAY,
      );
    await say('Chosen', 'more', 200);
    await say('Sought', 'sought', 0);
    await say('Sought Once', 'sought', 90);
    const { loved, familiar, named } = await drawPortrait(NOW);
    expect(loved.map(({ name }) => name)).toEqual(['Chosen', 'Sought']);
    expect(familiar.get(artistKey('Sought'))?.care).toBeCloseTo(2.5);
    expect(familiar.get(artistKey('Sought Once'))?.care).toBeCloseTo(2.5 / 8);
    expect([...named]).toEqual([artistKey('Chosen')]);
    // The search of today is as good as new.
    await say('Sought Once', 'sought', 0);
    expect((await drawPortrait(NOW)).loved).toHaveLength(3);
  });
});
