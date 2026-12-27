import type { DatabaseSync } from 'node:sqlite';

import type { HeardLines } from 'holy-player';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProviderError, type Track } from '@/providers/types';
import { parseLrc, type RawLyrics } from '@/services/lyrics/lrc';

import { migrate, openDatabase } from './database';
import { lrcOf, STARTS, earOf } from './song';

const state = vi.hoisted(() => ({ db: undefined as unknown }));
const player = vi.hoisted(() => ({ hearLines: vi.fn<(id: string) => Promise<HeardLines | null>>() }));
const ask = vi.hoisted(() => ({
  youtube: vi.fn<(song: Track) => Promise<RawLyrics | null>>(),
  lrclib: vi.fn<() => Promise<RawLyrics | null>>(),
  netease: vi.fn<() => Promise<RawLyrics | null>>(),
}));
vi.mock('holy-player', () => ({ default: player }));
vi.mock('@/db/client', () => ({
  prepareDatabase: () => Promise.resolve(),
  get db() {
    return state.db;
  },
}));
vi.mock('@/services/lyrics/libraries', () => ({ LIBRARIES: Object.entries(ask) }));

const { queryClient } = await import('@/lib/queryClient');
const { lyricsQuery } = await import('@/services/lyrics');
const { hearWords } = await import('@/services/lyrics/hear');
type Heard = Awaited<ReturnType<typeof hearWords>>;

const track: Track = {
  id: 'deezer:1',
  source: 'deezer',
  sourceId: '1',
  title: 'Song',
  artist: 'Artist',
  durationMs: 90_000,
};
const words = (starts: readonly number[]): RawLyrics => ({
  synced: lrcOf(starts),
  plain: 'plain',
  instrumental: false,
});
const later = (seconds: number) => STARTS.map((start) => start + seconds);
/** Somebody was in a hurry. */
const CARELESS = STARTS.map((start, index) => start + ((index * 7) % 5) * 0.4 - 0.8);

describe('hearWords', () => {
  let sqlite: DatabaseSync;
  beforeEach(() => {
    const opened = openDatabase();
    sqlite = opened.sqlite;
    state.db = opened.db;
    migrate(sqlite);
    queryClient.clear();
    vi.resetAllMocks();
    ask.youtube.mockResolvedValue(null);
    ask.lrclib.mockResolvedValue(null);
    ask.netease.mockResolvedValue(null);
    player.hearLines.mockResolvedValue({ lines: earOf(STARTS), isWhole: true });
  });

  const hear = (song = track) => hearWords(song, song.durationMs);
  const saved = () => sqlite.prepare('SELECT synced, is_heard, shift_ms FROM lyrics').get();
  /** How far from the voice the line is that is the furthest away. */
  const awayOf = ({ moved }: Heard) => {
    const lines = parseLrc(moved?.synced ?? '').filter(({ text }) => text);
    if (lines.length !== STARTS.length) return Infinity;
    return Math.max(...lines.map(({ timeMs }, index) => Math.abs(timeMs - STARTS[index]! * 1000)));
  };

  it('moves the words to the voice, remembers that and never listens again', async () => {
    ask.youtube.mockResolvedValue(words(later(1.2)));
    const heard = await hear();
    expect(awayOf(heard)).toBeLessThan(80);
    expect(heard.isDone).toBe(true);
    expect(queryClient.getQueryData(lyricsQuery(track).queryKey)).toEqual(heard.moved);
    expect(saved()).toMatchObject({ is_heard: 1, synced: heard.moved!.synced });

    queryClient.clear();
    expect(await hear()).toEqual({ moved: null, isDone: true });
    expect(player.hearLines).toHaveBeenCalledTimes(1);
    expect(ask.lrclib).toHaveBeenCalledTimes(1);
    expect(ask.youtube).toHaveBeenCalledTimes(1);
  });

  it('compares them with what the other libraries say', async () => {
    ask.youtube.mockResolvedValue(words(CARELESS));
    ask.lrclib.mockResolvedValue({ ...words(CARELESS), others: [{ synced: lrcOf(later(-0.6)) }] });
    ask.netease.mockRejectedValue(new Error('down'));
    expect(awayOf(await hear())).toBeLessThan(200);
  });

  it('shows the words of the library that writes them best, even if another has answered before', async () => {
    const loud = lrcOf(later(0.4)).toUpperCase();
    ask.youtube.mockRejectedValueOnce(new Error('slow'));
    ask.lrclib.mockResolvedValue({ synced: loud, plain: null, instrumental: false });
    const song = { ...track, id: 'deezer:6' };
    expect((await queryClient.fetchQuery(lyricsQuery(song)))?.synced).toBe(loud);
    ask.youtube.mockResolvedValue(words(CARELESS));
    const { moved } = await hear(song);
    expect(parseLrc(moved?.synced ?? '').find(({ text }) => text)?.text).toBe('line number 0 of it');
  });

  it('listens again another time if there was nobody to ask', async () => {
    ask.youtube.mockResolvedValue(words(later(1.2)));
    ask.lrclib.mockRejectedValue(new Error('offline'));
    ask.netease.mockRejectedValue(new Error('offline'));
    const heard = await hear({ ...track, id: 'deezer:5' });
    expect(awayOf(heard)).toBeLessThan(80);
    expect(heard).toMatchObject({ moved: { isHeard: false }, isDone: false });
  });

  it('waits until there is enough of the song', async () => {
    ask.youtube.mockResolvedValue(words(later(1.2)));
    player.hearLines.mockResolvedValueOnce(null);
    expect(await hear()).toEqual({ moved: null, isDone: false });
    player.hearLines.mockResolvedValueOnce({ lines: earOf(STARTS, 20), isWhole: false });
    expect(await hear()).toEqual({ moved: null, isDone: false });
    expect(saved()).toMatchObject({ is_heard: 0 });
    // Most of it is enough if the words fit well.
    player.hearLines.mockResolvedValueOnce({ lines: earOf(STARTS, 60), isWhole: false });
    const heard = await hear();
    expect(awayOf(heard)).toBeLessThan(80);
    expect(heard.isDone).toBe(true);
  });

  it('moves the words by the first part of the song and settles it when the rest is there', async () => {
    const song = { ...track, id: 'deezer:2' };
    ask.youtube.mockResolvedValue(words(CARELESS));
    player.hearLines.mockResolvedValueOnce({ lines: earOf(STARTS, 45), isWhole: false });
    const first = await hear(song);
    expect(first).toMatchObject({ moved: { isHeard: false }, isDone: false });
    expect(saved()).toMatchObject({ is_heard: 0, synced: first.moved!.synced });
    // Nothing has changed since then.
    player.hearLines.mockResolvedValueOnce({ lines: earOf(STARTS, 45), isWhole: false });
    expect(await hear(song)).toEqual({ moved: null, isDone: false });

    expect(await hear(song)).toMatchObject({ moved: { isHeard: true }, isDone: true });
    expect(ask.lrclib).toHaveBeenCalledTimes(1);
  });

  it('looks for other words if the recording is not as long as the catalog says', async () => {
    ask.youtube.mockImplementation(({ durationMs }) =>
      Promise.resolve(words(durationMs === 90_000 ? later(0.5) : CARELESS)),
    );
    const heard = await hear({ ...track, id: 'deezer:4', durationMs: 97_000 });
    expect(awayOf(heard)).toBeLessThan(80);
    expect(ask.youtube).toHaveBeenCalledTimes(2);
    expect(sqlite.prepare('SELECT sound_ms FROM lyrics').get()).toMatchObject({ sound_ms: 90_000 });
  });

  it('knows how long the recording is that has been found for a song', async () => {
    const song = { ...track, id: 'deezer:7', durationMs: 97_000 };
    sqlite.prepare('INSERT INTO matches VALUES (?, ?, 1)').run(song.id, JSON.stringify(track));
    ask.youtube.mockResolvedValue(words(later(1.2)));
    expect(awayOf(await hear(song))).toBeLessThan(80);
    expect(ask.youtube.mock.calls.map(([{ durationMs }]) => durationMs)).toEqual([90_000]);
  });

  it('keeps the words made for the real length when the song is about to play again', async () => {
    const song = { ...track, id: 'deezer:8', durationMs: 97_000 };
    ask.youtube.mockResolvedValue(words(later(0.5)));
    await hear(song);
    const settled = saved();
    expect(settled).toMatchObject({ is_heard: 1 });
    queryClient.clear();
    expect(await hear(song)).toEqual({ moved: null, isDone: true });
    expect(saved()).toEqual(settled);
    expect(ask.youtube).toHaveBeenCalledTimes(2);
  });

  it('makes do with the words that are there if others cannot be looked for', async () => {
    const song = { ...track, id: 'deezer:9', durationMs: 97_000 };
    ask.youtube.mockResolvedValueOnce(words(later(0.5)));
    for (const library of [ask.youtube, ask.lrclib, ask.netease]) {
      library.mockRejectedValue(new ProviderError('network', 'lyrics', 'offline'));
    }
    const heard = await hear(song);
    expect(awayOf(heard)).toBeLessThan(80);
    expect(heard.isDone).toBe(false);
  });

  it('listens to a sped up song to its end, for only then its speed is known', async () => {
    const edit = { ...track, id: 'deezer:3', title: 'Song (sped up)' };
    // The words were made for a recording that is 1 % shorter.
    ask.youtube.mockResolvedValue(words(STARTS.map((start) => start * 0.99)));
    player.hearLines.mockResolvedValueOnce({ lines: earOf(STARTS, 60), isWhole: false });
    expect((await hear(edit)).isDone).toBe(false);
    const heard = await hear(edit);
    expect(heard.isDone).toBe(true);
    expect(awayOf(heard)).toBeLessThan(150);
  });

  it('leaves alone the words that the user has moved', async () => {
    ask.youtube.mockResolvedValue(words(later(1.2)));
    await queryClient.fetchQuery(lyricsQuery(track));
    sqlite.exec('UPDATE lyrics SET shift_ms = 300');
    queryClient.clear();
    expect(await hear()).toEqual({ moved: null, isDone: true });
    expect(player.hearLines).not.toHaveBeenCalled();
    expect(saved()).toMatchObject({ is_heard: 0, shift_ms: 300 });
  });

  it('does not listen to a song without words or without timestamps', async () => {
    expect(await hear()).toEqual({ moved: null, isDone: true });
    ask.lrclib.mockResolvedValue({ synced: null, plain: 'plain', instrumental: false });
    queryClient.clear();
    sqlite.exec('DELETE FROM lyrics');
    expect(await hear()).toEqual({ moved: null, isDone: true });
    expect(player.hearLines).not.toHaveBeenCalled();
  });
});
