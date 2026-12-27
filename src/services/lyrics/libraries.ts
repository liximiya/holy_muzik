import { device } from '@/lib/device';

import type { Libraries, Source } from './find';
import { fetchFromLrclib } from './lrclib';
import { fetchFromNetEase } from './netease';
import { fetchFromYouTube } from './youtube';

/** Android 7.0 does not know the kind of key this one has, and never gets an answer from it. */
const lrclib: Source =
  device.sdk === 24 ? (track, signal) => fetchFromLrclib(track, signal).catch(() => null) : fetchFromLrclib;

/** YouTube Music has timed its words for the very recordings that are played here most often. */
export const LIBRARIES: Libraries = [
  ['youtube', fetchFromYouTube],
  ['lrclib', lrclib],
  ['netease', fetchFromNetEase],
];
