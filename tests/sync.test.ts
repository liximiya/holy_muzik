import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addToHistory,
  addToPlaylist,
  allPlaylists,
  clearHistory,
  createPlaylist,
  deletePlaylist,
  likedIds,
  playlistById,
  removeFromPlaylist,
  renamePlaylist,
  savedTrack,
  setLiked,
  setOwnCover,
} from '@/db/library';
import { describeTrack, forgetTracks, keepWords } from '@/db/phone';
import { coverOf, mergeLibrary, readLibrary, sharedFiles, stampOf, takeCover } from '@/db/sync';
import { allOpinions, forgetOpinion, saveOpinion } from '@/db/taste';
import { mergeOrder } from '@/lib/mergeOrder';
import type { Track } from '@/providers/types';

import { migrate, openDatabase } from './database';

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('@/db/client', () => ({
  get db() {
    return state.db;
  },
}));

type Device = ReturnType<typeof openDatabase>;
let phone: Device;
let tv: Device;
let clock = 1_000_000;

beforeEach(() => {
  [phone, tv] = [openDatabase(), openDatabase()];
  migrate(phone.sqlite);
  migrate(tv.sqlite);
  // Every action has a time of its own.
  vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
});
afterEach(() => vi.restoreAllMocks());

async function on<T>(device: Device, work: () => Promise<T>): Promise<T> {
  state.db = device.db;
  return work();
}

/** As the two devices do it: the television tells everything it has, and the phone answers. */
async function sync() {
  const theirs = await on(tv, () => readLibrary());
  const toPhone = await on(phone, () => mergeLibrary(theirs, { follows: false }));
  const ours = await on(phone, () => readLibrary());
  const toTv = await on(tv, () => mergeLibrary(ours, { follows: true }));
  return { toPhone, toTv };
}

const song = (id: string): Track => ({
  id: `youtube:${id}`,
  source: 'youtube',
  sourceId: id,
  title: id,
  artist: 'Somebody',
  durationMs: 1000,
});
const [a, b, c, d, e] = [song('a'), song('b'), song('c'), song('d'), song('e')];
const ids = (songs: readonly { id: string }[] | undefined) => songs?.map(({ id }) => id);
const listsOf = async () =>
  Promise.all(
    (await allPlaylists()).map(async ({ id, title }) => [title, ids((await playlistById(id))?.tracks)]),
  );

it('keeps songs beside those they were added after', () => {
  expect(mergeOrder(['1', '2', '3'], ['0', '1', 'x', 'y', '3', 'z'])).toEqual([
    '0',
    '1',
    'x',
    'y',
    '2',
    '3',
    'z',
  ]);
  expect(mergeOrder([], ['1', '2'])).toEqual(['1', '2']);
  expect(mergeOrder(['1', '2'], [])).toEqual(['1', '2']);
});

describe('two devices', () => {
  it('have the same songs in the same order afterwards, and none is lost', async () => {
    await on(phone, () => setLiked([a, b], true));
    await on(tv, () => setLiked([b, c], true));
    await on(phone, () => createPlaylist('Road', [a, b]));
    await on(tv, () => createPlaylist('Party', [c, d]));
    const { toPhone, toTv } = await sync();
    const liked = await on(phone, likedIds);
    expect(new Set(liked)).toEqual(new Set([a.id, b.id, c.id]));
    expect((await on(tv, () => readLibrary())).likes).toEqual((await on(phone, () => readLibrary())).likes);
    expect(await on(tv, listsOf)).toEqual(await on(phone, listsOf));
    expect(await on(tv, listsOf)).toHaveLength(2);
    expect(toPhone.songs).toBe(2);
    expect(toTv.songs).toBe(2);
  });

  it('change nothing the second time', async () => {
    await on(phone, () => createPlaylist('Road', [a, b]));
    await on(tv, () => setLiked([c], true));
    await sync();
    const before = [await on(phone, stampOf), await on(tv, stampOf)];
    expect((await sync()).toTv.songs).toBe(0);
    expect([await on(phone, stampOf), await on(tv, stampOf)]).toEqual(before);
  });

  it('do not bring back what was taken out, and do not take it out elsewhere', async () => {
    await on(phone, () => setLiked([a, b], true));
    const road = await on(phone, () => createPlaylist('Road', [a, b, c]));
    await on(phone, () => createPlaylist('Old', [d]));
    await sync();
    await on(phone, () => setLiked([a], false));
    await on(phone, () => removeFromPlaylist(road, [b.id]));
    await on(phone, async () =>
      deletePlaylist((await allPlaylists()).find(({ title }) => title === 'Old')?.id ?? 0),
    );
    await sync();
    await sync();
    expect(await on(phone, likedIds)).toEqual([b.id]);
    expect(await on(phone, listsOf)).toEqual([['Road', [a.id, c.id]]]);
    expect(new Set(await on(tv, likedIds))).toEqual(new Set([a.id, b.id]));
    const onTv = new Map((await on(tv, listsOf)) as [string, string[]][]);
    expect(onTv.get('Old')).toEqual([d.id]);
    expect(new Set(onTv.get('Road'))).toEqual(new Set([a.id, b.id, c.id]));
    // The user has changed their mind.
    await on(phone, () => setLiked([a], true));
    await on(phone, () => addToPlaylist(road, [b]));
    await sync();
    expect(await on(phone, likedIds)).toHaveLength(2);
    expect(await on(tv, listsOf)).toContainEqual(['Road', [a.id, c.id, b.id]]);
  });

  it('remember what was taken out of a playlist that had another name for itself', async () => {
    const own = await on(tv, () => createPlaylist('Road', [a, b]));
    await on(tv, () => removeFromPlaylist(own, [b.id]));
    await on(phone, () => createPlaylist(' road', [a, b, c]));
    await sync();
    await sync();
    expect(await on(tv, async () => ids((await playlistById(own))?.tracks))).toEqual([a.id, c.id]);
  });

  it('join a playlist of one service, and never two namesakes into one', async () => {
    const ref = { source: 'youtube', kind: 'playlist', sourceId: 'x' } as const;
    await on(phone, () => createPlaylist('One', [a], { ref }));
    await on(tv, () => createPlaylist('Another name', [b], { ref }));
    await on(phone, () => createPlaylist('Mix', [c]));
    await on(phone, () => createPlaylist('Mix', [d]));
    await on(tv, () => createPlaylist('Mix', [e]));
    await sync();
    expect(await on(tv, listsOf)).toEqual(await on(phone, listsOf));
    expect(await on(tv, listsOf)).toHaveLength(3);
  });

  it('take the later name', async () => {
    const road = await on(phone, () => createPlaylist('Road', [a]));
    await sync();
    await on(phone, () => renamePlaylist(road, 'Long road'));
    const [there] = await on(tv, allPlaylists);
    await on(tv, () => addToPlaylist(there?.id ?? 0, [b]));
    await sync();
    expect(await on(tv, listsOf)).toEqual([['Long road', [a.id, b.id]]]);
    expect(await on(phone, listsOf)).toEqual([['Long road', [a.id, b.id]]]);
  });

  it('ask for a picture once', async () => {
    const road = await on(phone, () => createPlaylist('Road', [a]));
    await on(phone, () => setOwnCover(road, 'file://1.jpg'));
    const [uid = ''] = (await sync()).toTv.covers;
    const cover = await on(phone, () => coverOf(uid));
    expect(cover?.cover).toBe('file://1.jpg');
    await on(tv, () => takeCover(uid, 'file://tv.jpg', cover?.coverAt ?? 0));
    expect(await sync()).toMatchObject({ toTv: { covers: [] }, toPhone: { covers: [] } });
  });

  it('leave the songs of the phone itself where their files are', async () => {
    const own = { ...song('mine'), source: 'local' as const };
    await on(phone, () => createPlaylist('Road', [a, own, b]));
    await sync();
    expect(await on(tv, listsOf)).toEqual([['Road', [a.id, b.id]]]);
    await on(tv, async () => addToPlaylist((await allPlaylists())[0]?.id ?? 0, [c]));
    await sync();
    expect(await on(phone, listsOf)).toEqual([['Road', [a.id, own.id, b.id, c.id]]]);
  });

  describe('with the files of the phone', () => {
    const file = (n: string, title = n): Track => ({
      id: `local:${n}`,
      source: 'local',
      sourceId: n,
      title,
      artist: 'Me',
      artworkUrl: `content://${n}`,
      durationMs: 1000,
    });
    async function exchange(me = 'aa') {
      const theirs = await on(tv, () => readLibrary());
      await on(phone, () => mergeLibrary(theirs, { follows: false, me }));
      const ours = await on(phone, () => readLibrary(me));
      return { ours, toTv: await on(tv, () => mergeLibrary(ours, { follows: true })) };
    }
    const tvSong = (id: string) => on(tv, () => savedTrack(id));

    it('bring those the user has chosen, under a name of their own', async () => {
      await on(phone, () => setLiked([file('7', 'My name')], true));
      await on(phone, () => createPlaylist('Road', [a, file('8'), b]));
      await on(phone, () => addToHistory(file('9'), 1000, 'chosen'));
      // The television has another file with the same number.
      await on(tv, () => setLiked([file('7', 'Of the television')], true));
      const { ours } = await exchange();
      expect(ours.looks).toEqual({ 'local:@aa.7': 'content://7', 'local:@aa.8': 'content://8' });
      expect(await tvSong('local:@aa.7')).toMatchObject({ title: 'My name', sourceId: '@aa.7' });
      expect((await tvSong('local:@aa.7'))?.artworkUrl).toBeUndefined();
      expect(await tvSong('local:7')).toMatchObject({ title: 'Of the television' });
      expect(await tvSong('local:@aa.9')).toBeUndefined();
      expect(await on(tv, listsOf)).toEqual([['Road', [a.id, 'local:@aa.8', b.id]]]);
      const files = await on(phone, () => sharedFiles('aa'));
      expect(files.map(({ own, track }) => [own, track.id]).sort()).toEqual([
        ['local:7', 'local:@aa.7'],
        ['local:8', 'local:@aa.8'],
      ]);
    });

    it('know them again when they come back', async () => {
      await on(phone, () => setLiked([file('7')], true));
      await exchange();
      await on(tv, async () => createPlaylist('Mine', [(await savedTrack('local:@aa.7'))!, c]));
      await exchange();
      expect(ids((await on(phone, () => readLibrary())).tracks)).toEqual([c.id]);
      expect(await on(phone, listsOf)).toEqual([['Mine', ['local:7', c.id]]]);
      expect((await on(phone, () => savedTrack('local:7')))?.artworkUrl).toBe('content://7');
      expect(await on(phone, () => savedTrack('local:@aa.7'))).toBeUndefined();
    });

    it('do not go to another phone', async () => {
      await on(phone, () => setLiked([file('7')], true));
      await exchange();
      const theirs = await on(tv, () => readLibrary());
      const other = openDatabase();
      migrate(other.sqlite);
      await on(other, () => mergeLibrary(theirs, { follows: false, me: 'bb' }));
      expect(await on(other, likedIds)).toHaveLength(0);
    });

    it('follow a new name, and what was deleted on the phone does not come back', async () => {
      await on(phone, () => setLiked([file('7')], true));
      await on(phone, () => createPlaylist('Road', [file('7')]));
      await exchange();
      const before = await on(phone, stampOf);
      await on(phone, () => keepWords('local:7', { title: 'Another' }));
      await on(phone, () => describeTrack({ ...file('7'), title: 'Another' }));
      expect(await on(phone, stampOf)).not.toBe(before);
      expect((await exchange()).toTv.renewed).toEqual(['local:@aa.7']);
      expect(await tvSong('local:@aa.7')).toMatchObject({ title: 'Another' });
      expect((await exchange()).toTv.renewed).toEqual([]);
      await on(phone, () => forgetTracks(['local:7']));
      await exchange();
      expect(await on(phone, likedIds)).toHaveLength(0);
      expect(await on(phone, listsOf)).toEqual([['Road', []]]);
    });
  });

  it('share the history and the opinions, and a cleared history stays clear', async () => {
    await on(phone, () => addToHistory(a, 1000, 'chosen'));
    await on(tv, () => addToHistory(b, 1000, 'offered'));
    await on(phone, () => saveOpinion({ id: 'artist:x', verdict: 'never', name: 'X', artworkUrl: null }));
    await sync();
    await sync();
    expect((await on(tv, () => readLibrary())).history).toHaveLength(2);
    expect((await on(phone, () => readLibrary())).history).toHaveLength(2);
    expect(await on(tv, allOpinions)).toHaveLength(1);
    await on(phone, clearHistory);
    await on(phone, () => forgetOpinion('artist:x'));
    await sync();
    expect((await on(phone, () => readLibrary())).history).toHaveLength(0);
    expect(await on(phone, allOpinions)).toHaveLength(0);
    expect((await on(tv, () => readLibrary())).history).toHaveLength(2);
  });
});
