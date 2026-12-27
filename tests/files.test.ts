import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Track } from '@/providers/types';
import { listsIn, WANTED_FILES } from '@/services/import/files';

const state = vi.hoisted(() => ({
  liked: [] as Track[],
  playlists: [] as { title: string; tracks: Track[] }[],
}));
vi.mock('@/db/library', () => ({
  createPlaylist: async (title: string, tracks: Track[]) => state.playlists.push({ title, tracks }),
}));
vi.mock('@/lib/queryClient', () => ({ refreshLibrary: vi.fn() }));
vi.mock('@/services/import/favourites', () => ({
  addFavourites: async (tracks: Track[]) => void state.liked.push(...tracks),
}));
vi.mock('@/store/settings', () => ({ isSourceEnabled: () => true }));
vi.mock('@/providers/registry', () => ({
  providerOf: (source: string) => ({
    searchTracks: async (query: string) =>
      query.includes('Unknown')
        ? []
        : [
            {
              id: `${source}:${query}`,
              source,
              sourceId: query,
              artist: query.split(' ')[0],
              title: query.split(' ').slice(1).join(' '),
              durationMs: query.includes('Edit') ? 400_000 : 0,
            },
          ],
  }),
}));

const { bringLists } = await import('@/services/import/bringLists');

const ID = '4uLU6hMCjMI75M1A2tKUQC';
const names = (songs: readonly { artist: string; title: string }[]) =>
  songs.map(({ artist, title }) => `${artist} - ${title}`);

describe('lists in files', () => {
  it('a table with several playlists', () => {
    const text = [
      'Track name,Artist name,Album,Playlist name,Spotify - id',
      `Get Lucky,Daft Punk,RAM,Road trip,${ID}`,
      'Группа крови,Кино,,Любимые треки,',
      '"Hello, Goodbye",The Beatles,,Road trip,',
    ].join('\n');
    const [road, liked] = listsIn({ name: 'My library.csv', text });
    expect(road).toMatchObject({ title: 'Road trip', isLiked: false });
    expect(names(road!.songs)).toEqual(['Daft Punk - Get Lucky', 'The Beatles - Hello, Goodbye']);
    // It is known exactly which song it is.
    expect(road!.songs[0]!.track?.id).toBe(`spotify:${ID}`);
    expect(liked).toMatchObject({ title: 'Любимые треки', isLiked: true });
  });

  it('what Spotify sends to those who ask for their data', () => {
    const library = JSON.stringify({
      tracks: [{ artist: 'Кино', album: 'Группа крови', track: 'Война', uri: `spotify:track:${ID}` }],
      albums: [{ artist: 'Кино', album: 'Группа крови' }],
    });
    expect(listsIn({ name: 'YourLibrary.json', text: library })).toMatchObject([
      { isLiked: true, songs: [{ title: 'Война', track: { sourceId: ID } }] },
    ]);
    const playlists = JSON.stringify({
      playlists: [
        {
          name: 'Утро',
          items: [
            { track: { trackName: 'One', artistName: 'A', trackUri: `spotify:track:${ID}` } },
            { track: null, episode: { episodeName: 'A talk' } },
          ],
        },
        { name: 'Empty', items: [] },
      ],
    });
    const found = listsIn({ name: 'Playlist1.json', text: playlists });
    expect(found.map(({ title, songs }) => [title, songs.length])).toEqual([['Утро', 1]]);
  });

  it('a list of a player on the computer, without repeats', () => {
    const text =
      '\uFEFF#EXTM3U\r\n#EXTINF:215,Кино - Пачка сигарет\r\nC:\\Music\\1.mp3\r\n#EXTINF:215,Кино - Пачка сигарет\r\n2.mp3';
    const [found] = listsIn({ name: 'my_best_songs.m3u8', text });
    expect(found).toMatchObject({ title: 'my best songs', isLiked: false });
    expect(found!.songs).toEqual([{ artist: 'Кино', title: 'Пачка сигарет', durationMs: 215_000 }]);
  });

  it('nothing in what is not a list', () => {
    expect(listsIn({ name: 'letter.txt', text: 'Dear friend,\nhow are you?' })).toEqual([]);
    expect(listsIn({ name: 'broken.json', text: '{"tracks": [' })).toEqual([]);
    expect(listsIn({ name: 'other.json', text: '[1, 2, {"a": null}]' })).toEqual([]);
  });

  it('only files with songs are taken out of an archive', () => {
    const isWanted = (name: string) => new RegExp(WANTED_FILES, 'i').test(name);
    expect(['YourLibrary.json', 'Playlist1.json', 'Playlist_2.json', 'songs.csv'].every(isWanted)).toBe(true);
    expect(['Userdata.json', 'Payments.json', 'StreamingHistory_music_0.json'].some(isWanted)).toBe(false);
  });
});

describe('bringing lists over', () => {
  beforeEach(() => {
    state.liked = [];
    state.playlists = [];
  });
  const lists = listsIn({
    name: 'library.csv',
    text: 'title,artist,playlist\nOne,A,Liked songs\nTwo,Unknown,Night\nThree,B,Night\nFour,Unknown,Lost',
  });

  it('liked songs join the liked ones, the rest become playlists', async () => {
    const steps: [number, number][] = [];
    const brought = await bringLists(
      lists,
      (done, found) => steps.push([done, found]),
      new AbortController().signal,
    );
    expect(brought).toEqual({ found: 2, playlists: [1] });
    expect(names(state.liked)).toEqual(['A - One']);
    expect(state.playlists.map(({ title, tracks }) => [title, names(tracks)])).toEqual([
      ['Night', ['B - Three']],
    ]);
    expect(steps.at(-1)).toEqual([4, 2]);
  });

  it('another edit of a song is better than none', async () => {
    const text = '#EXTM3U\n#EXTINF:215,A - Edit\n1.mp3\n#EXTINF:215,Unknown - Edit\n2.mp3';
    await bringLists(listsIn({ name: 'Night.m3u8', text }), () => {}, new AbortController().signal);
    expect(names(state.playlists[0]!.tracks)).toEqual(['A - Edit']);
  });

  it('a list that has been stopped halfway is not kept', async () => {
    const stop = new AbortController();
    const brought = await bringLists(lists, (done) => done === 2 && stop.abort(), stop.signal);
    expect(brought.found).toBe(1);
    expect(state.playlists).toEqual([]);
  });
});
