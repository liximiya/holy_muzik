import type { DownloadInfo } from 'holy-player';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Track } from '@/providers/types';
import { createLine } from '@/services/downloads/line';
import { progressOf, useDownloads, type DownloadItem } from '@/store/downloads';

import { migrate, openDatabase } from './database';

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('@/db/client', () => ({
  get db() {
    return state.db;
  },
}));
vi.mock('@/store/storage', () => ({ readJson: () => null, writeJson: () => undefined }));
vi.mock('@/services/lyrics/save', () => ({ saveLyricsOfDownloads: () => Promise.resolve() }));
vi.mock('react-native', () => ({ Platform: { OS: 'android', Version: 29 }, PermissionsAndroid: {} }));

/** What the app has told the phone to do. */
const phone = vi.hoisted(() => ({
  there: [] as { id: string; status: string }[],
  loaded: [] as string[],
  cancelled: [] as string[],
  deleted: [] as string[],
  hear: (_: { items: { id: string; status: string }[] }) => {},
}));
vi.mock('holy-player', () => ({
  default: {
    addListener: (_: string, hear: typeof phone.hear) => (phone.hear = hear),
    getDownloads: () => Promise.resolve(phone.there),
    download: (songs: string) => {
      phone.loaded.push(...(JSON.parse(songs) as Track[]).map(({ id }) => id));
      return Promise.resolve();
    },
    cancelDownloads: (ids: string[]) => Promise.resolve(void phone.cancelled.push(...ids)),
    deleteDownloads: (ids: string[]) => Promise.resolve(void phone.deleted.push(...ids)),
  },
}));

const { download, followDownloads, refreshDownloads, removeDownloads } = await import('@/services/downloads');
const { downloadedIds, rememberDownloads } = await import('@/db/library');

const song = (id: string): Track => ({
  id,
  source: 'youtube',
  sourceId: id,
  title: id,
  artist: 'x',
  durationMs: 1000,
});
const songs = ['a', 'b', 'c', 'd'].map(song);
const many = Array.from({ length: 40 }, (_, n) => song(`s${n}`));

const item = (status: DownloadItem['status'], percent = 0) => ({ status, percent }) as DownloadItem;

describe('progressOf', () => {
  it('says that nothing is on the phone', () => {
    expect(progressOf({}, songs)).toEqual({ stage: 'none', part: 0 });
  });

  it('counts whole songs and the parts of those that are coming', () => {
    const items = { a: item('done', 100), b: item('active', 50), c: item('queued') };
    expect(progressOf(items, songs)).toEqual({ stage: 'coming', part: 1.5 / 4 });
  });

  it('is not done while a song is missing', () => {
    const items = { a: item('done'), b: item('done'), c: item('done'), d: item('failed') };
    expect(progressOf(items, songs).stage).toBe('none');
  });

  it('does not wait for files of the phone', () => {
    const mixed = [songs[0]!, { ...songs[1]!, source: 'local' as const }];
    expect(progressOf({ a: item('done') }, mixed)).toEqual({ stage: 'done', part: 1 });
  });
});

describe('createLine', () => {
  const open = () => {
    const loaded: string[] = [];
    const cancelled: string[] = [];
    const line = createLine({
      load: (all) => loaded.push(...all.map(({ id }) => id)),
      cancel: (ids) => cancelled.push(...ids),
    });
    const tell = (status: DownloadInfo['status'], ...ids: string[]) =>
      line.hear(ids.map((id) => ({ id, status }))).map(({ id }) => id);
    return { line, loaded, cancelled, tell };
  };
  const ids = (from: number, to: number) => many.slice(from, to).map(({ id }) => id);

  it('gives the phone a few songs, and more when it has almost finished', () => {
    const { line, loaded, tell } = open();
    line.add(many);
    expect(loaded).toEqual(ids(0, 12));
    tell('done', ...ids(0, 5));
    expect(loaded).toHaveLength(12);
    tell('failed', 's5');
    expect(loaded).toEqual(ids(0, 18));
  });

  it('forgets songs that were waiting without telling the phone', () => {
    const { line, loaded, cancelled } = open();
    line.add(many);
    line.remove(many.map(({ id }) => id));
    expect(cancelled).toEqual(ids(0, 12));
    expect(loaded).toHaveLength(12);
  });

  it('does not tell about a cancelled song what is already out of date', () => {
    const { line, tell } = open();
    line.add(many.slice(0, 2));
    line.remove(['s0']);
    expect(tell('active', 's0', 's1')).toEqual(['s1']);
    expect(tell('removed', 's0')).toEqual(['s0']);
    line.add([many[0]!]);
    expect(tell('active', 's0')).toEqual(['s0']);
  });

  it('asks for a song once', () => {
    const { line, loaded } = open();
    line.add(many.slice(0, 3));
    line.add(many.slice(0, 4));
    expect(loaded).toEqual(ids(0, 4));
  });

  it('goes on after what the phone has been busy with', () => {
    const { line, loaded, tell } = open();
    line.takeUp(ids(0, 8).map((id) => ({ id, status: 'queued' })));
    line.add(many.slice(8, 20));
    expect(loaded).toEqual([]);
    tell('done', 's0', 's1');
    expect(loaded).toEqual(ids(8, 14));
  });
});

describe('downloads', () => {
  const statuses = () =>
    Object.fromEntries(Object.entries(useDownloads.getState().items).map(([id, { status }]) => [id, status]));

  beforeEach(() => {
    const { sqlite, db } = openDatabase();
    migrate(sqlite);
    state.db = db;
    // What is left from the test before.
    phone.hear({ items: many.map(({ id }) => ({ id, status: 'removed' })) });
    Object.assign(phone, { there: [], loaded: [], cancelled: [], deleted: [] });
    useDownloads.setState({ items: {} });
  });
  followDownloads();

  it('a long list is cancelled at once', async () => {
    expect(await download(many)).toBe(40);
    expect(phone.loaded).toHaveLength(12);
    await removeDownloads(many.map(({ id }) => id));
    expect(phone.cancelled).toHaveLength(12);
    expect(phone.deleted).toEqual([]);
    expect(await downloadedIds()).toEqual([]);
    phone.hear({ items: many.slice(0, 12).map(({ id }) => ({ id, status: 'removing' })) });
    expect(statuses()).toEqual({});
  });

  it('what was waiting when the app was closed comes later', async () => {
    await rememberDownloads(many.slice(0, 5));
    phone.there = [
      { id: 's0', status: 'done' },
      { id: 's1', status: 'active' },
    ];
    useDownloads.setState({ items: { s1: item('queued'), s2: item('queued'), s3: item('done') } });
    await refreshDownloads();
    // s3 is not there although it should be, so nothing is loaded without the user asking for it.
    expect(statuses()).toEqual({ s0: 'done', s1: 'active', s2: 'queued' });
    expect(phone.loaded).toEqual(['s2']);
  });

  it('a deletion that was interrupted is finished', async () => {
    await rememberDownloads(many.slice(0, 1));
    phone.there = [
      { id: 's0', status: 'done' },
      { id: 's1', status: 'done' },
    ];
    await refreshDownloads();
    expect(phone.deleted).toEqual(['s1']);
    expect(statuses()).toEqual({ s0: 'done' });
  });

  it('a song asked for again waits until its files are gone', async () => {
    useDownloads.setState({ items: { s0: item('done') } });
    await rememberDownloads(many.slice(0, 1));
    const removal = removeDownloads(['s0']);
    await download(many.slice(0, 1));
    expect(phone.loaded).toEqual([]);
    await removal;
    await vi.waitFor(async () => expect(await downloadedIds()).toEqual(['s0']));
    expect(phone.loaded).toEqual(['s0']);
  });
});
