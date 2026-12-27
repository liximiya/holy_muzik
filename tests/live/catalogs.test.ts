import { describe, expect, it } from 'vitest';

import { deezer, providerOf, providers, SEARCHABLE, youtube } from '@/providers/registry';
import { SourceResolver } from '@/providers/SourceResolver';
import type { Track } from '@/providers/types';
import { openLink } from '@/services/import/links';
import { parseLrc } from '@/services/lyrics/lrc';
import { fetchFromLrclib } from '@/services/lyrics/lrclib';

function expectGoodTracks(tracks: Track[], atLeast: number) {
  expect(tracks.length).toBeGreaterThanOrEqual(atLeast);
  for (const track of tracks) {
    expect(track.id).toBe(`${track.source}:${track.sourceId}`);
    expect(track.title).toBeTruthy();
    expect(track.artist).toBeTruthy();
  }
  const known = tracks.filter((track) => track.durationMs > 10_000).length;
  expect(known / tracks.length).toBeGreaterThan(0.9);
}

describe.concurrent('search', () => {
  // Here there is no phone to look for files on.
  it.each(SEARCHABLE.filter((id) => id !== 'local'))('%s', async (id) => {
    const query = id === 'audius' ? 'lofi' : 'Miyagi Andy Panda';
    const tracks = await providerOf(id).searchTracks(query);
    expectGoodTracks(tracks, 5);
    expect(tracks.filter((track) => track.artworkUrl).length).toBeGreaterThan(3);
  });
  it('albums', async () => {
    const [fromDeezer, fromYouTube] = await Promise.all([
      deezer.searchCollections('album', 'daft punk discovery'),
      youtube.searchCollections('album', 'daft punk discovery'),
    ]);
    expect(fromDeezer[0]?.title).toMatch(/discovery/i);
    expect(fromYouTube[0]?.title).toMatch(/discovery/i);
    expectGoodTracks((await youtube.getCollection(fromYouTube[0]!)).tracks, 10);
  });
  it('radio', async () => {
    const track = (await youtube.searchTracks('daft punk get lucky'))[0]!;
    expectGoodTracks(await youtube.getRadio(track), 20);
  });
});

describe.concurrent('links', () => {
  it.each([
    ['Spotify playlist', 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', 40],
    ['Spotify album', 'https://open.spotify.com/album/4m2880jivSbbyEGAKfITCa', 13],
    [
      'Apple playlist',
      'https://music.apple.com/us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb',
      40,
    ],
    ['Apple album', 'https://music.apple.com/us/album/random-access-memories/617154241', 13],
    ['Yandex playlist', 'https://music.yandex.ru/users/music-blog/playlists/1175', 50],
    ['Yandex chart', 'https://music.yandex.ru/chart', 50],
    ['Deezer playlist', 'https://www.deezer.com/playlist/3155776842', 90],
    [
      'YouTube playlist over 100 tracks',
      'https://music.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI',
      130,
    ],
  ])('%s', async (_name, link, count) => {
    const opened = await openLink(link);
    expect(opened.type).toBe('collection');
    if (opened.type !== 'collection') return;
    expect(opened.collection.title).toBeTruthy();
    expectGoodTracks(opened.collection.tracks, count);
  });
  it.each([
    ['Spotify', 'https://open.spotify.com/track/2Foc5Q5nqNiosCNqttzHof'],
    ['Apple', 'https://music.apple.com/us/album/get-lucky/617154241?i=617154366'],
    ['Yandex', 'https://music.yandex.ru/album/1767585/track/16201639'],
    ['Deezer', 'https://www.deezer.com/track/67238735'],
    ['YouTube', 'https://youtu.be/4D7u5KF7SP8'],
  ])('%s track', async (_name, link) => {
    const opened = await openLink(link);
    expect(opened).toMatchObject({
      type: 'track',
      track: { title: expect.stringMatching(/get lucky/i), artist: expect.stringMatching(/daft punk/i) },
    });
  });
});

describe.concurrent('lyrics', () => {
  it.each([
    [
      'English',
      {
        title: 'Get Lucky (feat. Pharrell Williams & Nile Rodgers)',
        artist: 'Daft Punk',
        album: 'Random Access Memories',
        durationMs: 369_000,
      },
    ],
    ['another alphabet', { title: 'Medina', artist: 'Jah Khalib', durationMs: 222_000 }],
    ['artist in another alphabet', { title: 'Дельфины', artist: 'LUNA', durationMs: 245_000 }],
    ['Russian', { title: 'Группа крови', artist: 'Кино', durationMs: 285_000 }],
  ])('%s', async (_name, track) => {
    const lyrics = await fetchFromLrclib(track);
    expect(parseLrc(lyrics?.synced ?? '').length).toBeGreaterThan(15);
  });
  it('of a mash-up', async () => {
    const lyrics = await fetchFromLrclib({
      title: 'не виновен x snd',
      artist: 'хардкор',
      durationMs: 154_000,
    });
    expect(lyrics?.synced).toBeNull();
    expect(lyrics?.plain?.split('\n').length).toBeGreaterThan(15);
  });
  it('from YouTube Music', async () => {
    const words = await youtube.getWords('Lc9LhiYpU_M');
    expect(words?.lines.length).toBeGreaterThan(15);
    expect(words?.lines[0]?.startMs).toBeGreaterThan(0);
  });
  it('unknown song', async () => {
    expect(
      await fetchFromLrclib({ title: 'zzqxv no such song 9917', artist: 'nobody 5521', durationMs: 1000 }),
    ).toBeNull();
  });
});

it('finds a cover for a song from a Spotify list', async () => {
  const playlist = await openLink('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');
  const track = playlist.type === 'collection' ? playlist.collection.tracks[0] : undefined;
  expect(track).toBeDefined();
  if (track) expect(await providerOf('spotify').getArtwork?.(track)).toMatch(/^https:\/\/.+\/image\//);
});

it('names a clip like a song', async () => {
  const [clip, upload] = await Promise.all([
    youtube.getTrack('fHI8X4OXluQ'),
    youtube.getTrack('jNQXAC9IVRw'), // the first video on YouTube, nothing to do with music
  ]);
  expect(clip.artist).toBe('The Weeknd');
  expect(clip.title).not.toContain('The Weeknd');
  expectGoodTracks([clip, upload], 2);
  // Both sizes of a clip's cover really exist.
  const covers = ['mqdefault', 'hq720'].map((name) => `https://i.ytimg.com/vi/fHI8X4OXluQ/${name}.jpg`);
  for (const cover of covers) expect((await fetch(cover, { method: 'HEAD' })).status).toBe(200);
});

describe('the most popular song comes first', () => {
  const resolver = new SourceResolver({ providers });
  it.each([
    ['numb', 'linkin park'],
    ['hello', 'adele'],
    ['shape of you', 'ed sheeran'],
    ['медина', 'jah khalib'],
    ['пчеловод', 'rasa'],
    ['макан', 'macan'],
  ])('%s', async (query, artist) => {
    const { tracks } = await resolver.search(query, SEARCHABLE, () => undefined);
    expect(tracks[0]?.artist.toLowerCase()).toContain(artist);
  });
});
