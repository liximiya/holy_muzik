import { expect, it } from 'vitest';

import { pickAudioPlaylist } from '@/providers/YouTubeMusicProvider';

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
