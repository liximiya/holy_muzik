import { describe, expect, it } from 'vitest';

import { setHttpTransport } from '@/lib/http';
import { DeezerMetadataProvider } from '@/providers/DeezerMetadataProvider';
import { YandexMusicProvider } from '@/providers/YandexMusicProvider';

/** Answers of a service by the beginning of the address. */
function answer(pages: Record<string, unknown>): void {
  setHttpTransport(async (url) => {
    const page = Object.entries(pages).find(([start]) => url.includes(start));
    return { status: page ? 200 : 404, url, body: JSON.stringify(page?.[1] ?? {}) };
  });
}

describe('the page of an artist from Yandex', () => {
  const yandex = new YandexMusicProvider();
  const info = {
    artist: { name: 'MACAN', cover: { uri: 'covers.yandex/1/%%' } },
    stats: { lastMonthListeners: 5_000_000 },
    popularTracks: [
      { id: 1, title: 'IVL', artists: [{ name: 'MACAN' }], durationMs: 158_000 },
      { id: 2, title: 'Broken', artists: [] },
    ],
    alsoAlbums: [{ id: 30, title: 'Сборник', year: 2024 }],
    playlists: [{ kind: 3, uid: 77, title: 'Лучшее', cover: { uri: 'covers.yandex/2/%%?1' } }],
    similarArtists: [{ id: 8, name: 'Miyagi' }, { name: 'no id' }],
  };

  it('has songs, records, playlists and similar artists', async () => {
    answer({
      '/brief-info': { result: info },
      '/direct-albums': {
        result: {
          albums: [
            { id: 10, title: 'Новый', type: 'single', releaseDate: '2026-11-07T00:00:00+03:00' },
            { id: 11, title: 'Старый', year: 2021 },
          ],
        },
      },
    });
    const page = await yandex.getArtist('5');
    expect(page).toMatchObject({
      name: 'MACAN',
      listeners: 5_000_000,
      artworkUrl: 'https://covers.yandex/1/%%',
    });
    expect(page.tracks.map(({ title }) => title)).toEqual(['IVL']);
    expect(page.releases.map(({ title, type, date }) => [title, type, date])).toEqual([
      ['Новый', 'single', '2026-11-07'],
      ['Старый', 'album', '2021'],
    ]);
    expect(page.appearsOn).toHaveLength(1);
    expect(page.playlists[0]?.sourceId).toBe('77/3');
    expect(page.similar.map(({ title }) => title)).toEqual(['Miyagi']);
  });

  it('is an error when there is no such artist', async () => {
    answer({ '/brief-info': { result: {} }, '/direct-albums': { result: {} } });
    await expect(yandex.getArtist('5')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the page of an artist from Deezer', () => {
  it('puts the newest records first', async () => {
    answer({
      '/artist/9/top': { data: [{ id: 1, title: 'Numb', artist: { name: 'Linkin Park' }, duration: 187 }] },
      '/artist/9/albums': {
        data: [
          { id: 1, title: 'Meteora', record_type: 'album', release_date: '2003-03-24' },
          { id: 2, title: 'Heavy Is the Crown', record_type: 'single', release_date: '2024-09-24' },
        ],
      },
      '/artist/9/related': { data: [{ id: 3, name: 'Papa Roach' }] },
      '/artist/9': { id: 9, name: 'Linkin Park', picture_xl: 'https://deezer/9.jpg' },
    });
    const page = await new DeezerMetadataProvider().getArtist('9');
    expect(page).toMatchObject({ name: 'Linkin Park', artworkUrl: 'https://deezer/9.jpg' });
    expect(page.tracks[0]).toMatchObject({ title: 'Numb', durationMs: 187_000 });
    expect(page.releases.map(({ title, type }) => [title, type])).toEqual([
      ['Heavy Is the Crown', 'single'],
      ['Meteora', 'album'],
    ]);
    expect(page.similar[0]?.title).toBe('Papa Roach');
  });
});
