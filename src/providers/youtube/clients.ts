import { DESKTOP_USER_AGENT } from '@/lib/http';

/**
 * YouTube serves audio differently to each of its own apps, and from time to time
 * stops serving one of them. Clients are tried from top to bottom.
 *
 * When playback breaks, this table is the place to look: compare it with
 * `INNERTUBE_CLIENTS` in yt-dlp and run `npm run test:live`.
 */
export interface YouTubeClient {
  /** Value of the `X-YouTube-Client-Name` header. */
  headerId: string;
  context: Record<string, string | number>;
  userAgent: string;
  /** What this client can play to the end, best first: a plain file or a playlist of segments. */
  delivery: ('file' | 'hls')[];
}

/** Checked 2026-12-26: each entry downloads whole tracks without a PO token. */
export const YOUTUBE_CLIENTS: YouTubeClient[] = [
  {
    headerId: '92',
    context: {
      clientName: 'IOS_PRODUCER',
      clientVersion: '0.147.945',
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '18.3.2.22D82',
    },
    userAgent: 'com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    delivery: ['file', 'hls'],
  },
  {
    headerId: '101',
    context: {
      clientName: 'VISIONOS',
      clientVersion: '1.02',
      deviceMake: 'Apple',
      deviceModel: 'RealityDevice17,1',
      osName: 'visionOS',
      osVersion: '26.5.23O471',
    },
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    // Plain files of this client end with HTTP 403 after the first megabyte.
    delivery: ['hls'],
  },
];

/** Used for search, playlists and radio. */
export const MUSIC_WEB = {
  context: { clientName: 'WEB_REMIX', clientVersion: '1.20260707.12.00', hl: 'en', gl: 'US' },
  userAgent: DESKTOP_USER_AGENT,
};

/** Only the phone app gets the words of songs with timestamps. */
export const MUSIC_PHONE = {
  context: { clientName: 'ANDROID_MUSIC', clientVersion: '7.21.50', hl: 'en', gl: 'US' },
  userAgent: 'com.google.android.apps.youtube.music/7.21.50 (Linux; U; Android 14) gzip',
};
