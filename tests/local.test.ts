import { describe, expect, it } from 'vitest';

import { describeSong, LocalProvider, type PhoneSong } from '@/providers/LocalProvider';

const song = (change: Partial<PhoneSong> = {}): PhoneSong => ({
  id: '7',
  title: 'track01',
  cover: 'content://covers/7',
  durationMs: 180_000,
  ...change,
});

describe('a song of the phone', () => {
  it('is called as its tags say', () => {
    expect(
      describeSong(song({ title: 'Кукушка', artist: 'Кино', album: 'Чёрный альбом', file: 'x - y.mp3' })),
    ).toMatchObject({ id: 'local:7', title: 'Кукушка', artist: 'Кино', album: 'Чёрный альбом' });
  });

  it('is called as its file when it has no tags', () => {
    expect(describeSong(song({ artist: '<unknown>', file: 'Linkin_Park - Numb.mp3' }))).toMatchObject({
      artist: 'Linkin Park',
      title: 'Numb',
    });
    expect(describeSong(song({ file: 'Би-2 — Мой рок-н-ролл - live.flac' }))).toMatchObject({
      artist: 'Би-2',
      title: 'Мой рок-н-ролл - live',
    });
  });

  it('has no invented artist', () => {
    expect(
      describeSong(song({ artist: '<unknown>', title: 'Voice 12', file: 'Voice 12.m4a' })),
    ).toMatchObject({ artist: '', title: 'Voice 12' });
  });
});

describe('search among the songs of the phone', () => {
  const local = new LocalProvider();
  local.load = async () =>
    [
      song({ id: '1', title: 'Кукушка', artist: 'Кино' }),
      song({ id: '2', title: 'Группа крови', artist: 'КИНО' }),
      song({ id: '3', title: 'Numb', artist: 'Linkin Park' }),
    ].map(describeSong);
  const found = async (query: string) => (await local.searchTracks(query)).map(({ sourceId }) => sourceId);

  it('finds by the title, by the artist and by both', async () => {
    expect(await found('кукушка')).toEqual(['1']);
    expect(await found('кино')).toEqual(['1', '2']);
    expect(await found('linkin park numb')).toEqual(['3']);
    expect(await found('metallica')).toEqual([]);
  });

  it('gives no more than asked for', async () => {
    expect(await local.searchTracks('кино', { limit: 1 })).toHaveLength(1);
  });
});
