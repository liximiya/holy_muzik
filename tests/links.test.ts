import { describe, expect, it } from 'vitest';

import { findUrl, isMusicLink, parseLink, queryIn } from '@/services/import/links';
import { parseTextList, withoutRepeats } from '@/services/import/textList';

const open = (link: string) => {
  const url = findUrl(link);
  return url && parseLink(url);
};
const collection = (source: string, kind: string, sourceId: string) => ({
  type: 'collection',
  ref: { source, kind, sourceId },
});
const track = (source: string, sourceId: string) => ({ type: 'track', source, sourceId });

describe('parseLink', () => {
  it.each([
    ['https://music.youtube.com/watch?v=4D7u5KF7SP8&si=abc', track('youtube', '4D7u5KF7SP8')],
    ['https://youtu.be/4D7u5KF7SP8?t=10', track('youtube', '4D7u5KF7SP8')],
    ['https://www.youtube.com/watch?v=4D7u5KF7SP8&list=RDAMVM4D7u5KF7SP8', track('youtube', '4D7u5KF7SP8')],
    [
      'https://music.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI',
      collection('youtube', 'playlist', 'PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI'),
    ],
    [
      'https://open.spotify.com/intl-de/track/2Foc5Q5nqNiosCNqttzHof?si=1',
      track('spotify', '2Foc5Q5nqNiosCNqttzHof'),
    ],
    [
      'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
      collection('spotify', 'playlist', '37i9dQZF1DXcBWIGoYBM5M'),
    ],
    ['https://www.deezer.com/ru/album/6575789', collection('deezer', 'album', '6575789')],
    ['https://music.apple.com/us/album/get-lucky/617154241?i=617154366', track('apple', '617154366')],
    ['https://www.shazam.com/en-us/song/1499378607/blinding-lights', track('apple', '1499378607')],
    [
      'https://music.apple.com/ru/playlist/hits/pl.f4d106fed2bd41149aaacabb233eb5eb',
      collection('apple', 'playlist', 'ru/pl.f4d106fed2bd41149aaacabb233eb5eb'),
    ],
    ['https://music.yandex.ru/album/1767585/track/16201639', track('yandex', '16201639')],
    [
      'https://music.yandex.kz/users/music-blog/playlists/1175',
      collection('yandex', 'playlist', 'music-blog/1175'),
    ],
    [
      'https://music.yandex.ru/playlists/ed.2111e2b6-587d-a600-2fea-54df7c314477',
      collection('yandex', 'playlist', 'ed.2111e2b6-587d-a600-2fea-54df7c314477'),
    ],
    ['https://soundcloud.com/artist/song-name', track('soundcloud', '@artist/song-name')],
    ['https://soundcloud.com/artist/sets/mix', collection('soundcloud', 'playlist', '@artist/sets/mix')],
    ['https://soundcloud.com/artist', collection('soundcloud', 'artist', '@artist')],
  ])('%s', (link, expected) => expect(open(link)).toEqual(expected));

  it('finds a link inside shared text', () => {
    expect(open('Послушай это: https://youtu.be/4D7u5KF7SP8, огонь!')).toEqual(
      track('youtube', '4D7u5KF7SP8'),
    );
    expect(open('open.spotify.com/track/2Foc5Q5nqNiosCNqttzHof')).toEqual(
      track('spotify', '2Foc5Q5nqNiosCNqttzHof'),
    );
  });
  it('ignores everything else', () => {
    expect(isMusicLink('daft punk')).toBe(false);
    expect(isMusicLink('https://example.com/track/1')).toBe(false);
    expect(isMusicLink('https://soundcloud.com/discover')).toBe(false);
    expect(isMusicLink('https://notyoutube.com/watch?v=4D7u5KF7SP8')).toBe(false);
    expect(isMusicLink('https://on.soundcloud.com/abc')).toBe(true);
  });
});

describe('queryIn', () => {
  it('leaves the words that may be a song', () => {
    expect(queryIn('«Группа крови на рукаве»\nhttps://example.com/1')).toBe('Группа крови на рукаве');
    expect(queryIn('https://example.com')).toBe('');
  });
  it('does not cut a long text in the middle of a word', () => {
    expect(queryIn('слово '.repeat(40))).toBe('слово '.repeat(15).trim());
  });
});

describe('parseTextList', () => {
  it('reads typed lists, numbering and durations', () => {
    expect(parseTextList('1. Кино - Группа крови 4:45\nDaft Punk – Get Lucky\nпросто текст')).toEqual([
      { artist: 'Кино', title: 'Группа крови', durationMs: 0 },
      { artist: 'Daft Punk', title: 'Get Lucky', durationMs: 0 },
    ]);
  });
  it('reads M3U', () => {
    expect(parseTextList('#EXTM3U\n#EXTINF:285,Кино - Группа крови\nC:\\music\\1.mp3')).toEqual([
      { artist: 'Кино', title: 'Группа крови', durationMs: 285_000 },
    ]);
  });
  it('reads CSV with quotes and removes duplicates', () => {
    const csv =
      'Track Name,Artist Name(s),Track Duration (ms)\n"Hello, World","A;B",1000\n"Hello, World","A;B",1000';
    expect(withoutRepeats(parseTextList(csv))).toEqual([
      { title: 'Hello, World', artist: 'A, B', durationMs: 1000 },
    ]);
  });
});
