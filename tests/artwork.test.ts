import { expect, it } from 'vitest';

import { artworkAt } from '@/lib/artwork';

it.each([
  [
    'https://yt3.googleusercontent.com/abc=w120-h120-l90-rj',
    'https://yt3.googleusercontent.com/abc=w200-h200-l90-rj',
  ],
  [
    'https://cdn-images.dzcdn.net/images/cover/x/500x500-000000-80-0-0.jpg',
    'https://cdn-images.dzcdn.net/images/cover/x/200x200-000000-80-0-0.jpg',
  ],
  [
    'https://is1-ssl.mzstatic.com/image/thumb/a/b.jpg/100x100bb.jpg',
    'https://is1-ssl.mzstatic.com/image/thumb/a/b.jpg/200x200bb.jpg',
  ],
  [
    'https://is1-ssl.mzstatic.com/image/thumb/a/b.jpg/{w}x{h}bb.{f}',
    'https://is1-ssl.mzstatic.com/image/thumb/a/b.jpg/200x200bb.jpg',
  ],
  ['https://i1.sndcdn.com/artworks-1-large.jpg', 'https://i1.sndcdn.com/artworks-1-t200x200.jpg'],
  [
    'https://avatars.yandex.net/get-music-content/1/2/%%',
    'https://avatars.yandex.net/get-music-content/1/2/200x200',
  ],
  [
    'https://avatars.yandex.net/get-music-user-playlist/1/2.3.4/%%?1798111276429',
    'https://avatars.yandex.net/get-music-user-playlist/1/2.3.4/200x200?1798111276429',
  ],
  [
    'https://image-cdn-ak.spotifycdn.com/image/ab67616d0000b2738863bc11d2aa12b54f5aeb36',
    'https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e028863bc11d2aa12b54f5aeb36',
  ],
  [
    'https://i.ytimg.com/vi/fHI8X4OXluQ/sddefault.jpg?sqp=-oaymwEWCJ&rs=AMzJL3k',
    'https://i.ytimg.com/vi/fHI8X4OXluQ/mqdefault.jpg',
  ],
  ['https://example.com/cover.png', 'https://example.com/cover.png'],
])('%s', (url, expected) => expect(artworkAt(url, 200)).toBe(expected));

it('asks for the large frame of a clip only for the player', () => {
  const url = 'https://i.ytimg.com/vi/fHI8X4OXluQ/mqdefault.jpg';
  expect(artworkAt(url, 512)).toBe(url);
  expect(artworkAt(url, 700)).toBe('https://i.ytimg.com/vi/fHI8X4OXluQ/hq720.jpg');
});

it('accepts a missing cover', () => expect(artworkAt(undefined, 100)).toBeUndefined());
