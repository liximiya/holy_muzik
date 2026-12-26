import { describe, expect, it } from 'vitest';

import { providers } from '@/providers/registry';
import { SourceResolver } from '@/providers/SourceResolver';
import type { AudioStream, IMusicProvider, Track } from '@/providers/types';
import { YOUTUBE_CLIENTS } from '@/providers/youtube/clients';
import { YouTubeMusicProvider } from '@/providers/YouTubeMusicProvider';

const MB = 1024 * 1024;

async function get(url: string, stream: AudioStream, range?: string): Promise<Response> {
  return fetch(url, {
    headers: { ...stream.headers, ...(range ? { Range: range } : {}) },
    signal: AbortSignal.timeout(30_000),
  });
}

/** Downloads the WHOLE track the way the player does. YouTube likes to serve 1 MB and then refuse. */
async function download(stream: AudioStream): Promise<number> {
  if (stream.kind === 'hls') {
    const playlist = await (await get(stream.url, stream)).text();
    const segments = playlist.split('\n').filter((line) => line && !line.startsWith('#'));
    let size = 0;
    for (let i = 0; i < segments.length; i += 6) {
      const parts = await Promise.all(
        segments.slice(i, i + 6).map((segment) => get(new URL(segment, stream.url).href, stream)),
      );
      for (const part of parts) {
        expect(part.status).toBe(200);
        size += (await part.arrayBuffer()).byteLength;
      }
    }
    return size;
  }
  const length = stream.contentLength;
  if (!length) return (await (await get(stream.url, stream)).arrayBuffer()).byteLength;
  let size = 0;
  for (let from = 0; from < length; from += MB) {
    const to = Math.min(length, from + MB) - 1;
    const part = await get(stream.url, stream, `bytes=${from}-${to}`);
    expect(part.status, `at byte ${from} of ${length}`).toBe(206);
    size += (await part.arrayBuffer()).byteLength;
  }
  expect(size).toBe(length);
  return size;
}

async function firstStreams(provider: IMusicProvider, track: Track, count: number) {
  const streams: AudioStream[] = [];
  for await (const stream of provider.getStreams!(track, 'high')) {
    streams.push(stream);
    if (streams.length === count) break;
  }
  return streams;
}

describe.concurrent('audio', () => {
  for (const client of YOUTUBE_CLIENTS) {
    for (const [index, way] of client.delivery.entries()) {
      it(`YouTube ${String(client.context.clientName)} via ${way}`, async () => {
        const youtube = new YouTubeMusicProvider([client]);
        const track = (await youtube.searchTracks('Daft Punk Something About Us'))[0]!;
        const stream = (await firstStreams(youtube, track, index + 1))[index]!;
        const seconds = track.durationMs / 1000;
        expect(await download(stream)).toBeGreaterThan(seconds * 5_000);
      });
    }
  }

  it('SoundCloud', async () => {
    const soundcloud = providers.find((item) => item.id === 'soundcloud')!;
    const tracks = await soundcloud.searchTracks('phonk drift');
    const track = tracks.find((item) => item.durationMs < 240_000)!;
    const [stream] = await firstStreams(soundcloud, track, 1);
    expect(await download(stream!)).toBeGreaterThan((track.durationMs / 1000) * 5_000);
  });

  it('Audius', async () => {
    const audius = providers.find((item) => item.id === 'audius')!;
    const track = (await audius.searchTracks('lofi')).find((item) => item.durationMs < 300_000)!;
    const [stream] = await firstStreams(audius, track, 1);
    const response = await get(stream!.url, stream!, 'bytes=0-65535');
    expect([200, 206]).toContain(response.status);
    await response.body?.cancel();
  });

  it.each(['deezer', 'apple', 'yandex'] as const)(
    'a song found on %s plays from another service',
    async (source) => {
      const catalog = providers.find((item) => item.id === source)!;
      const track = (await catalog.searchTracks('Кино Группа крови'))[0]!;
      const audio = await new SourceResolver({ providers }).resolve(track, 'high');
      expect(audio.from.id).not.toBe(track.id);
      expect(Math.abs(audio.from.durationMs - track.durationMs)).toBeLessThan(8_000);
    },
  );
});
