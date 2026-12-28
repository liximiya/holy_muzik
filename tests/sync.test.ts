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
  setLiked,
  setOwnCover,
} from '@/db/library';
import { coverOf, mergeLibrary, readLibrary, stampOf, takeCover } from '@/db/sync';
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
  const theirs = await on(tv, readLibrary);
  const toPhone = await on(phone, () => mergeLibrary(theirs, { follows: false }));
  const ours = await on(phone, readLibrary);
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
    expect((await on(tv, readLibrary)).likes).toEqual((await on(phone, readLibrary)).likes);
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

  it('share the history and the opinions, and a cleared history stays clear', async () => {
    await on(phone, () => addToHistory(a, 1000, 'chosen'));
    await on(tv, () => addToHistory(b, 1000, 'offered'));
    await on(phone, () => saveOpinion({ id: 'artist:x', verdict: 'never', name: 'X', artworkUrl: null }));
    await sync();
    await sync();
    expect((await on(tv, readLibrary)).history).toHaveLength(2);
    expect((await on(phone, readLibrary)).history).toHaveLength(2);
    expect(await on(tv, allOpinions)).toHaveLength(1);
    await on(phone, clearHistory);
    await on(phone, () => forgetOpinion('artist:x'));
    await sync();
    expect((await on(phone, readLibrary)).history).toHaveLength(0);
    expect(await on(phone, allOpinions)).toHaveLength(0);
    expect((await on(tv, readLibrary)).history).toHaveLength(2);
  });
});
