import type { DatabaseSync } from 'node:sqlite';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { inOwnWords } from '@/providers/LocalProvider';
import type { Track } from '@/providers/types';

import { migrate, openDatabase } from './database';

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('@/db/client', () => ({
  get db() {
    return state.db;
  },
}));

const library = await import('@/db/library');
const phone = await import('@/db/phone');

const song = (id: string): Track => ({
  id: `local:${id}`,
  source: 'local',
  sourceId: id,
  title: `track0${id}`,
  artist: '',
  durationMs: 1000,
  artworkUrl: `content://covers/${id}`,
});

describe('songs of the phone in the words of the user', () => {
  let sqlite: DatabaseSync;
  beforeEach(() => {
    const opened = openDatabase();
    sqlite = opened.sqlite;
    state.db = opened.db;
    migrate(sqlite);
    sqlite.exec('PRAGMA foreign_keys = ON');
  });

  const wordsOf = async (id: string) => (await phone.phoneChanges()).get(`local:${id}`);

  it('keeps only what was changed and tells which picture is not needed any more', async () => {
    expect(await phone.keepWords('local:1', { title: 'Song' })).toBeNull();
    expect(await phone.keepWords('local:1', { ownCover: 'file:///a.jpg' })).toBeNull();
    expect(await phone.keepWords('local:1', { artist: 'Artist' })).toBeNull();
    const words = await wordsOf('1');
    expect(words).toMatchObject({
      title: 'Song',
      artist: 'Artist',
      ownCover: 'file:///a.jpg',
      isHidden: false,
    });
    expect(inOwnWords(song('1'), words!)).toMatchObject({
      id: 'local:1',
      title: 'Song',
      artist: 'Artist',
      artworkUrl: 'file:///a.jpg',
    });
    expect(await phone.keepWords('local:1', { ownCover: 'file:///b.jpg' })).toBe('file:///a.jpg');
    expect(await phone.forgetWords('local:1')).toBe('file:///b.jpg');
    expect(inOwnWords(song('1'), (await wordsOf('1'))!)).toEqual(song('1'));
  });

  it('an empty artist is also the word of the user', () => {
    const words = { title: null, artist: '', ownCover: null };
    expect(inOwnWords({ ...song('1'), artist: 'Unknown DJ' }, words)).toMatchObject({ artist: '' });
  });

  it('takes a song out of the app and back, and its name stays', async () => {
    await phone.keepWords('local:1', { title: 'Song' });
    await phone.setHidden(['local:1', 'local:2'], true);
    expect(await phone.countHidden()).toBe(2);
    await phone.setHidden(['local:1'], false);
    expect(await phone.countHidden()).toBe(1);
    expect(await wordsOf('1')).toMatchObject({ title: 'Song', isHidden: false });
  });

  it('renames a song wherever it is kept', async () => {
    await library.setLiked([song('1')], true);
    await phone.describeTrack({ ...song('1'), title: 'Song', artist: 'Artist' });
    expect(await library.likedTracks()).toMatchObject([{ title: 'Song', artist: 'Artist' }]);
  });

  it('leaves nothing of a song that is gone', async () => {
    const songs = [song('1'), song('2')];
    await library.setLiked(songs, true);
    const list = await library.createPlaylist('List', songs);
    await library.addToHistory(songs[0]!, 1000, 'chosen');
    await phone.keepWords('local:1', { ownCover: 'file:///a.jpg' });
    await phone.forgetTracks(['local:1']);
    expect(await phone.forgetChanges(['local:1', 'local:2'])).toEqual(['file:///a.jpg']);
    expect((await library.likedTracks()).map(({ id }) => id)).toEqual(['local:2']);
    expect((await library.playlistById(list))?.tracks.map(({ id }) => id)).toEqual(['local:2']);
    expect(await library.recentTracks()).toEqual([]);
    expect((await phone.phoneChanges()).size).toBe(0);
  });
});
