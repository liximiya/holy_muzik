import { expect, it } from 'vitest';

import { pickAudioPlaylist } from '@/providers/YouTubeMusicProvider';
import { parseQueueRow } from '@/providers/youtube/parse';

const manifest = `#EXTM3U
#EXT-X-MEDIA:URI="https://a/233.m3u8",TYPE=AUDIO,GROUP-ID="233",NAME="Default",DEFAULT=YES
#EXT-X-MEDIA:URI="https://a/234.m3u8",TYPE=AUDIO,GROUP-ID="234",NAME="Default",DEFAULT=YES
#EXT-X-STREAM-INF:BANDWIDTH=290288,CODECS="avc1.4D4015",AUDIO="234"
https://a/video.m3u8`;

it('takes audio of the wanted quality from a manifest with video', () => {
  expect(pickAudioPlaylist(manifest, 'high')?.url).toBe('https://a/234.m3u8');
  expect(pickAudioPlaylist(manifest, 'low')?.url).toBe('https://a/233.m3u8');
  expect(pickAudioPlaylist('#EXTM3U\nsegment.ts', 'high')).toBeNull();
});

it('tells two artists from one with a sign in the name', () => {
  const link = (text: string, browseId: string) => ({
    text,
    navigationEndpoint: { browseEndpoint: { browseId } },
  });
  const row = (...runs: object[]) => ({
    videoId: 'abc',
    title: { runs: [{ text: 'Song' }] },
    longBylineText: {
      runs: [...runs, { text: ' • ' }, link('Album', 'MPREb_1'), { text: ' • ' }, { text: '2016' }],
    },
  });
  const artist = (...runs: object[]) => parseQueueRow(row(...runs))?.artist;
  expect(artist(link('PHARAOH', 'UC1'), { text: ' & ' }, link('LSP', 'UC2'))).toBe('PHARAOH, LSP');
  expect(artist(link('A', 'UC1'), { text: ', ' }, link('B', 'UC2'), { text: ' & ' }, link('C', 'UC3'))).toBe(
    'A, B, C',
  );
  expect(artist(link('Miyagi & Эндшпиль', 'UC1'))).toBe('Miyagi & Эндшпиль');
  expect(artist({ text: 'Filatov & Karas' })).toBe('Filatov & Karas');
  expect(parseQueueRow(row(link('A', 'UC1')))?.album).toBe('Album');
});
