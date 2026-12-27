import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Track } from '@/providers/types';

import { migrate, migrations, openDatabase } from './database';

const state = vi.hoisted(() => ({ db: undefined as unknown, forgotten: [] as string[] }));
vi.mock('@/db/client', () => ({
  get db() {
    return state.db;
  },
}));

vi.mock('holy-player', () => ({
  default: { forgetPicture: async (uri: string) => void state.forgotten.push(uri) },
}));

let sqlite: ReturnType<typeof openDatabase>['sqlite'];

function open(): void {
  ({ sqlite, db: state.db } = openDatabase());
}

function song(id: string, more: Partial<Track> = {}): Track {
  return {
    id: `deezer:${id}`,
    source: 'deezer',
    sourceId: id,
    title: `Song ${id}`,
    artist: `Artist ${id}`,
    durationMs: 200_000,
    artworkUrl: `https://covers/${id}.jpg`,
    ...more,
  };
}

const library = await import('@/db/library');
const service = await import('@/services/playlists');

async function order(id: number): Promise<string> {
  return ((await library.playlistById(id))?.tracks ?? []).map((track) => track.sourceId).join('');
}

const letters = (text: string) => [...text].map((letter) => song(letter));

describe('playlists', () => {
  beforeEach(() => {
    open();
    migrate(sqlite);
  });

  it('puts a song in the place of another one', async () => {
    const id = await library.createPlaylist('Mine', letters('abcdef'));
    await library.moveInPlaylist(id, 'deezer:b', 'deezer:e');
    expect(await order(id)).toBe('acdebf');
    await library.moveInPlaylist(id, 'deezer:f', 'deezer:a');
    expect(await order(id)).toBe('facdeb');
    await library.moveInPlaylist(id, 'deezer:d', 'deezer:d');
    await library.moveInPlaylist(id, 'deezer:zz', 'deezer:d');
    expect(await order(id)).toBe('facdeb');
  });

  it('keeps the order right after songs were removed and added', async () => {
    const id = await library.createPlaylist('Mine', letters('abcdef'));
    const other = await library.createPlaylist('Other', letters('abcdef'));
    await library.removeFromPlaylist(id, ['deezer:c']);
    await library.addToPlaylist(id, letters('ghc'));
    expect(await order(id)).toBe('abdefghc');
    await library.moveInPlaylist(id, 'deezer:c', 'deezer:b');
    await library.moveInPlaylist(id, 'deezer:a', 'deezer:g');
    expect(await order(id)).toBe('cbdefgah');
    expect(await order(other)).toBe('abcdef');
  });

  it('takes many songs out at once', async () => {
    const many = Array.from({ length: 1200 }, (_, n) => song(`n${n}`));
    const id = await library.createPlaylist('Many', many);
    await library.removeFromPlaylist(
      id,
      many.slice(1, -1).map((track) => track.id),
    );
    expect((await library.playlistById(id))?.tracks.map((track) => track.id)).toEqual([
      'deezer:n0',
      'deezer:n1199',
    ]);
  });

  it('shows the own cover, then that of the service, then that of the first song', async () => {
    const id = await library.createPlaylist('Mine', [
      song('a', { artworkUrl: undefined }),
      song('b'),
      song('c'),
    ]);
    const cover = async () => {
      const listed = (await library.allPlaylists()).find((playlist) => playlist.id === id);
      expect((await library.playlistById(id))?.artworkUrl).toBe(listed?.artworkUrl);
      return listed?.artworkUrl;
    };
    expect(await cover()).toBe('https://covers/b.jpg');
    await library.moveInPlaylist(id, 'deezer:c', 'deezer:a');
    expect(await cover()).toBe('https://covers/c.jpg');
    expect(await library.setOwnCover(id, 'file:///one.jpg')).toBeNull();
    expect(await cover()).toBe('file:///one.jpg');
    expect(await library.setOwnCover(id, null)).toBe('file:///one.jpg');
    expect(await cover()).toBe('https://covers/c.jpg');

    const ref = { source: 'deezer', kind: 'playlist', sourceId: '7' } as const;
    const saved = await library.createPlaylist('Saved', letters('xy'), {
      ref,
      artworkUrl: 'https://service.jpg',
    });
    expect((await library.playlistById(saved))?.artworkUrl).toBe('https://service.jpg');
    const empty = await library.createPlaylist('Empty');
    expect((await library.allPlaylists()).find((playlist) => playlist.id === empty)?.artworkUrl).toBeNull();
  });

  it('puts the playlist changed last on top', async () => {
    vi.useFakeTimers({ now: 1_000 });
    const first = await library.createPlaylist('First', letters('ab'));
    vi.setSystemTime(2_000);
    await library.createPlaylist('Second', letters('ab'));
    vi.setSystemTime(3_000);
    await library.moveInPlaylist(first, 'deezer:b', 'deezer:a');
    vi.useRealTimers();
    expect((await library.allPlaylists()).map(({ title }) => title)).toEqual(['First', 'Second']);
  });
});

describe('joining playlists', () => {
  beforeEach(() => {
    open();
    migrate(sqlite);
    state.forgotten = [];
  });

  it('adds what is missing to the end and leaves the other one alone', async () => {
    const into = await library.createPlaylist('Into', letters('abc'));
    const from = await library.createPlaylist('From', [
      song('d'),
      // The same recording from another service, and the very same song.
      song('b2', {
        title: 'Song b',
        artist: 'Artist b',
        id: 'yandex:b2',
        source: 'yandex',
        durationMs: 201_000,
      }),
      song('c'),
      song('e'),
    ]);
    await service.joinPlaylists(into, from, false);
    expect(await order(into)).toBe('abcde');
    expect(await order(from)).toBe('db2ce');
  });

  it('can delete the other one together with the picture made for it', async () => {
    const into = await library.createPlaylist('Into', letters('ab'));
    const from = await library.createPlaylist('From', letters('bc'));
    await service.setCover(from, 'file:///covers/one.jpg');
    await service.setCover(from, 'file:///covers/two.jpg');
    expect(state.forgotten).toEqual(['file:///covers/one.jpg']);
    await service.joinPlaylists(into, from, true);
    expect(await order(into)).toBe('abc');
    expect(state.forgotten).toEqual(['file:///covers/one.jpg', 'file:///covers/two.jpg']);
    expect((await library.allPlaylists()).map(({ id }) => id)).toEqual([into]);
    expect(sqlite.prepare('SELECT count(*) AS n FROM playlist_tracks').get()).toEqual({ n: 3 });
  });
});

describe('the database of the version before', () => {
  it('forgets covers taken from songs and keeps those of services', async () => {
    open();
    migrate(sqlite, migrations.slice(0, 2));
    sqlite.exec(`
      INSERT INTO playlists (title, artwork_url, created_at, updated_at) VALUES ('Mine', 'https://old.jpg', 1, 2);
      INSERT INTO playlists (title, artwork_url, created_at, updated_at, source, source_kind, source_id)
        VALUES ('Saved', 'https://service.jpg', 1, 1, 'spotify', 'playlist', '1');
    `);
    migrate(sqlite, migrations.slice(2));
    expect((await library.allPlaylists()).map(({ artworkUrl }) => artworkUrl)).toEqual([
      null,
      'https://service.jpg',
    ]);
  });
});
