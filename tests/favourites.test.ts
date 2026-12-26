/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setHttpTransport } from '@/lib/http';
import { DeezerMetadataProvider } from '@/providers/DeezerMetadataProvider';
import { SoundCloudProvider } from '@/providers/SoundCloudProvider';
import type { Track } from '@/providers/types';
import { YandexMusicProvider } from '@/providers/YandexMusicProvider';
import { LIKED_PAGE, readPage, readSongs, waitForSignIn, type Reading } from '@/services/import/spotifyPage';

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('@/db/client', () => ({
  get db() {
    return state.db;
  },
}));
vi.mock('holy-player', () => ({ default: {} }));

/** Answers by a part of the address, and the addresses that were asked. */
function answer(pages: Record<string, unknown>): string[] {
  const asked: string[] = [];
  setHttpTransport(async (url) => {
    asked.push(url);
    const page = Object.entries(pages).find(([part]) => url.includes(part))?.[1];
    const body = typeof page === 'string' ? page : JSON.stringify(page ?? {});
    return { status: page ? 200 : 404, url, body };
  });
  return asked;
}

describe('favourite songs of a listener', () => {
  const like = (id: number, more: object = {}) => ({
    created_at: '2026-01-01',
    track: { id, title: `Song ${id}`, user: { username: 'Uploader' }, full_duration: 180_000, ...more },
  });
  const client = { 'm.soundcloud.com': `"clientId":"${'a'.repeat(32)}"` };

  it('SoundCloud: all the pages, with songs it would not play itself', async () => {
    const asked = answer({
      ...client,
      '/resolve': { kind: 'user', id: 7, likes_count: 3 },
      'offset=2': { collection: [like(3)], next_href: null },
      '/users/7/track_likes': {
        collection: [like(1), like(2, { policy: 'SNIP' }), { created_at: 'x', playlist: {} }],
        next_href: 'https://api-v2.soundcloud.com/users/7/track_likes?offset=2',
      },
    });
    const steps: [number, number][] = [];
    const tracks = await new SoundCloudProvider().getFavourites('https://soundcloud.com/some-one/likes?x=1', {
      onFound: (found, total) => steps.push([found.length, total]),
    });
    expect(tracks.map(({ sourceId }) => sourceId)).toEqual(['1', '2', '3']);
    expect(steps).toEqual([
      [2, 3],
      [3, 3],
    ]);
    expect(asked.find((url) => url.includes('/resolve'))).toContain(
      encodeURIComponent('https://soundcloud.com/some-one'),
    );
  });

  it('SoundCloud: a name that cannot be an address is not asked for', async () => {
    answer(client);
    await expect(new SoundCloudProvider().getFavourites('two words')).rejects.toMatchObject({
      code: 'unsupported',
    });
  });

  it('SoundCloud: finds oneself among those who like something', async () => {
    const user = (permalink: string, username: string, likes_count: number, avatar = 'x') => ({
      permalink,
      username,
      likes_count,
      avatar_url: `https://i1.sndcdn.com/avatars-${avatar}-large.jpg`,
    });
    answer({
      ...client,
      '/resolve': user('erik', 'Somebody', 12),
      '/search/users': {
        collection: [
          user('famous-erik', 'Erik the Famous', 0),
          user('erik-2', 'Not him', 5),
          user('erik-3', 'ERIK', 900, 'default_avatar'),
          user('erik', 'Somebody', 12),
        ],
      },
    });
    const found = await new SoundCloudProvider().findListeners(' erik ');
    expect(found.map(({ id, likes }) => [id, likes])).toEqual([
      ['erik', 12],
      ['erik-3', 900],
      ['erik-2', 5],
    ]);
    expect(found[1]?.artworkUrl).toBeUndefined();
    expect(found[0]).toMatchObject({ name: 'Somebody', address: '@erik' });
  });

  it('Deezer: the newest first', async () => {
    const row = (id: number) => ({ id, title: `Song ${id}`, duration: 100, artist: { name: 'A' } });
    answer({
      'index=0': { total: 101, data: Array.from({ length: 100 }, (_, n) => row(n + 1)) },
      'index=100': { total: 101, data: [row(101)] },
    });
    const tracks = await new DeezerMetadataProvider().getFavourites(
      'https://www.deezer.com/ru/profile/12345',
    );
    expect(tracks).toHaveLength(101);
    expect(tracks[0]?.sourceId).toBe('101');
    expect(tracks[100]?.sourceId).toBe('1');
  });

  it('Yandex: asks for the songs it knows only by numbers', async () => {
    const asked = answer({
      '/users/some.one/playlists/3': { result: { tracks: [{ id: 5 }, { id: 6 }] } },
      '/tracks?track-ids=': {
        result: [5, 6].map((id) => ({ id, title: `Song ${id}`, artists: [{ name: 'A' }], durationMs: 1000 })),
      },
    });
    const steps: [number, number][] = [];
    const tracks = await new YandexMusicProvider().getFavourites('some.one@yandex.ru', {
      onFound: (found, total) => steps.push([found.length, total]),
    });
    expect(tracks.map(({ sourceId }) => sourceId)).toEqual(['5', '6']);
    expect(steps).toEqual([[2, 2]]);
    expect(asked.some((url) => url.includes('track-ids=5,6'))).toBe(true);
  });
});

/** A page of Spotify that shows a few rows at a time. */
function page(total: number, { shows = 20, files = [] as number[], stops = Infinity } = {}) {
  let last = 0;
  return async (): Promise<string> => {
    last = Math.min(total, stops, last + shows);
    const rows = [];
    for (let n = Math.max(1, last - shows * 2); n <= last; n++) {
      if (files.includes(n)) continue;
      rows.push({
        place: n + 1,
        id: `id${n}?si=1`,
        title: ` Song ${n} `,
        artists: ['One', 'Two'],
        album: 'Album',
        time: '3:05',
        cover: 'https://i.scdn.co/image/ab67616d00004851aaaa',
      });
    }
    return JSON.stringify({
      host: 'open.spotify.com',
      path: '/collection/tracks',
      total,
      end: last + 1,
      rows,
    });
  };
}

const at = (host: string, path = '/') => JSON.stringify({ host, path, total: 0, end: 0, rows: [] });

describe('the page of Spotify', () => {
  const read = async (
    run: (script: string) => Promise<string | null>,
    controller = new AbortController(),
  ) => {
    const seen: Reading[] = [];
    const songs = await readSongs(run, LIKED_PAGE, {
      signal: controller.signal,
      onChange: (reading) => seen.push(reading),
      wait: async () => undefined,
    });
    return { songs, seen };
  };

  it('is understood row by row', () => {
    const state = readPage(
      JSON.stringify({
        host: 'open.spotify.com',
        path: '/collection/tracks',
        total: 2,
        end: 3,
        rows: [
          {
            place: 2,
            id: 'abc?si=5',
            title: 'One',
            artists: ['A', 'B'],
            album: 'C',
            time: '1:02:03',
            cover: '',
          },
          { place: 3, id: 'def', title: 'Two', artists: [], album: 'C', time: '3:05' },
          { place: 4, id: '', title: 'Three', artists: ['A'] },
        ],
      }),
    );
    expect(state).toMatchObject({ at: 'player', total: 2, isEnd: true });
    expect([...state.rows]).toEqual([
      [2, expect.objectContaining({ id: 'spotify:abc', artist: 'A, B', durationMs: 3_723_000 })],
    ]);
  });

  it('is told apart from the pages before it', () => {
    expect(readPage(null).at).toBe('nowhere');
    expect(readPage('"oops').at).toBe('nowhere');
    expect(readPage(at('accounts.spotify.com', '/ru/login')).at).toBe('signIn');
    expect(readPage(at('appleid.apple.com')).at).toBe('signIn');
    expect(readPage(at('accounts.spotify.com', '/ru/status')).at).toBe('account');
    expect(readPage(at('www.spotify.com', '/account/overview/')).at).toBe('account');
  });

  it('is read to the end, however long the list is', async () => {
    const { songs } = await read(page(1234));
    expect(songs.isWhole).toBe(true);
    expect(songs.tracks).toHaveLength(1234);
    expect(songs.tracks.map(({ sourceId }) => sourceId)).toEqual(
      Array.from({ length: 1234 }, (_, n) => `id${n + 1}`),
    );
    expect(songs.tracks[0]).toMatchObject({
      title: 'Song 1',
      artist: 'One, Two',
      durationMs: 185_000,
      artworkUrl: 'https://i.scdn.co/image/ab67616d0000b273aaaa',
    });
  });

  it('may have files of the user among the songs', async () => {
    const { songs } = await read(page(50, { files: [3, 49, 50] }));
    expect(songs.isWhole).toBe(true);
    expect(songs.tracks).toHaveLength(47);
  });

  it('gives what it has if it stops halfway', async () => {
    const { songs } = await read(page(500, { stops: 200 }));
    expect(songs).toMatchObject({ total: 500, isWhole: false });
    expect(songs.tracks).toHaveLength(200);
  });

  it('waits for the user to sign in, and leads them to their songs', async () => {
    const songs = page(30);
    const scripts: string[] = [];
    let look = 0;
    const { songs: result, seen } = await read(async (script) => {
      scripts.push(script);
      if (script.startsWith('location.href')) return 'null';
      look += 1;
      if (look < 100) return at('accounts.spotify.com', '/login');
      return look === 100 ? at('accounts.spotify.com', '/en/status') : songs();
    });
    expect(result.tracks).toHaveLength(30);
    expect(seen.slice(0, 99).every((reading) => reading.at === 'signIn' && !reading.isStuck)).toBe(true);
    expect(scripts.filter((script) => script.startsWith('location.href'))).toEqual([
      'location.href = "https://open.spotify.com/collection/tracks"',
    ]);
  });

  it.each([
    ['the songs', at('open.spotify.com', '/collection/tracks'), 'player'],
    ['their account', at('accounts.spotify.com', '/en/status'), 'account'],
  ])('lets the user sign in until they are sent to %s', async (_, signedIn, place) => {
    const answers = [
      null,
      at('accounts.spotify.com', '/en/login'),
      at('appleid.apple.com', '/auth/authorize'),
      signedIn,
      at('accounts.spotify.com', '/en/login'),
    ];
    const seen: string[] = [];
    await waitForSignIn(async () => answers.shift() ?? null, {
      signal: new AbortController().signal,
      onChange: (reading) => seen.push(reading.at),
      wait: async () => undefined,
    });
    expect(seen).toEqual(['nowhere', 'signIn', 'signIn', place]);
  });

  it('does not take songs of others for those of the user', async () => {
    const controller = new AbortController();
    const mine = page(30);
    const others = page(500);
    const leads: string[] = [];
    let look = 0;
    const { songs } = await read(async (script) => {
      if (script.startsWith('location.href')) {
        leads.push(script);
        return 'null';
      }
      look += 1;
      if (look > 80) return mine();
      return (await others()).replace('/collection/tracks', '/playlist/abc');
    }, controller);
    expect(songs.tracks).toHaveLength(30);
    expect(songs.total).toBe(30);
    // It is led to the songs a few times, but not for ever.
    expect(leads).toHaveLength(3);
  });

  it('says when it shows something else instead of the songs', async () => {
    const controller = new AbortController();
    const seen: boolean[] = [];
    await readSongs(async () => at('open.spotify.com', '/collection/tracks'), LIKED_PAGE, {
      signal: controller.signal,
      onChange: ({ isStuck }) => {
        seen.push(isStuck);
        if (seen.length === 60) controller.abort();
      },
      wait: async () => undefined,
    });
    expect(seen[10]).toBe(false);
    expect(seen[59]).toBe(true);
  });
});

const folder = new URL('../src/db/migrations/', import.meta.url);

/** The real tables in memory, through the same drizzle queries as on the phone. */
function open(): void {
  const sqlite = new DatabaseSync(':memory:');
  for (const name of readdirSync(folder)
    .filter((file) => file.endsWith('.sql'))
    .sort()) {
    for (const statement of readFileSync(new URL(name, folder), 'utf8').split('--> statement-breakpoint')) {
      sqlite.exec(statement);
    }
  }
  state.db = drizzle(async (query, params, method) => {
    const statement = sqlite.prepare(query);
    if (method === 'run') {
      statement.run(...params);
      return { rows: [] };
    }
    statement.setReturnArrays(true);
    const rows = statement.all(...params) as unknown as unknown[][];
    return { rows: method === 'get' ? (rows[0] ?? []) : rows };
  });
}

function song(source: 'spotify' | 'soundcloud', id: string, more: Partial<Track> = {}): Track {
  return {
    id: `${source}:${id}`,
    source,
    sourceId: id,
    title: `Song ${id}`,
    artist: `Artist ${id}`,
    durationMs: 200_000,
    ...more,
  };
}

const library = await import('@/db/library');
const { addFavourites, saveWhole } = await import('@/services/import/favourites');

describe('songs that have come over', () => {
  beforeEach(open);

  it('keep their order and are not repeated, from whatever player they come', async () => {
    const cloud = Array.from({ length: 700 }, (_, n) => song('soundcloud', String(n)));
    expect(await addFavourites(cloud)).toEqual({ added: 700, known: 0 });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const spotify = [
      song('spotify', 'new1'),
      // The same recording under the number of another service.
      song('spotify', 'x', { title: 'Song 5', artist: 'Artist 5, Guest', durationMs: 201_000 }),
      song('spotify', 'new2'),
      song('spotify', 'y', { title: 'Song 6 (Live)', artist: 'Artist 6' }),
    ];
    expect(await addFavourites(spotify)).toEqual({ added: 3, known: 1 });
    expect(await addFavourites(spotify)).toEqual({ added: 0, known: 4 });
    const liked = (await library.likedTracks()).map(({ id }) => id);
    expect(liked).toHaveLength(703);
    const isFromCloud = (id: string) => id.startsWith('soundcloud');
    expect(liked.filter((id) => !isFromCloud(id))).toEqual(['spotify:new1', 'spotify:new2', 'spotify:y']);
    expect(liked.filter(isFromCloud)).toEqual(cloud.map(({ id }) => id));
  });

  it('complete the playlist whose beginning was kept before', async () => {
    const ref = { source: 'spotify', kind: 'playlist', sourceId: 'list' } as const;
    const all = Array.from({ length: 120 }, (_, n) => song('spotify', String(n)));
    const id = await library.createPlaylist('List', all.slice(0, 100), { ref });
    expect(await saveWhole(ref, 'List', undefined, all)).toBe(id);
    const kept = await library.playlistById(id);
    expect(kept?.tracks.map((track) => track.id)).toEqual(all.map((track) => track.id));
    const other = await saveWhole({ ...ref, sourceId: 'other' }, 'Other', undefined, all);
    expect(other).not.toBe(id);
  });
});
