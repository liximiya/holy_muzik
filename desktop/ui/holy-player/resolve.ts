import type { NativeStream, PlayerTrack } from '../../../modules/holy-player';

import { emit } from './events';

/** No service has this track. `code` is `ProviderErrorCode` of the app. */
export class ResolveError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Several services may be asked one after another, each with its own shorter time. */
const TIMEOUT_MS = 45_000;

const waiting = new Map<
  number,
  { resolve: (stream: NativeStream) => void; reject: (error: Error) => void }
>();
const failed = new Set<string>();
let lastId = 0;

/** The last stream of this track did not play: the next one must be another. */
export const markFailed = (trackId: string) => void failed.add(trackId);
export const hasFailed = (trackId: string) => failed.has(trackId);

/** Addresses asked for in advance. They do not live long. */
const early = new Map<string, { at: number; stream: Promise<NativeStream> }>();
const FRESH_MS = 240_000;

/** Only the address: nothing is loaded for a song that may never be played. */
export function askEarly(track: PlayerTrack): void {
  for (const [id, { at }] of early) if (Date.now() - at > FRESH_MS) early.delete(id);
  if (early.has(track.id) || failed.has(track.id)) return;
  const stream = askForStream(track, 'play');
  early.set(track.id, { at: Date.now(), stream });
  // It is asked for again when its turn comes.
  stream.catch(() => early.delete(track.id));
}

/** Where the sound of a song is, perhaps known already. */
export function findStream(track: PlayerTrack): Promise<NativeStream> {
  const known = early.get(track.id);
  early.delete(track.id);
  const isGood = known && Date.now() - known.at < FRESH_MS && !failed.has(track.id);
  return isGood ? known.stream : askForStream(track, 'play');
}

/** Asks the app where the sound of a track is. */
export function askForStream(track: PlayerTrack, purpose: 'play' | 'download'): Promise<NativeStream> {
  const requestId = ++lastId;
  return new Promise<NativeStream>((resolve, reject) => {
    const timer = setTimeout(() => rejectStream(requestId, 'network', 'No answer from the app'), TIMEOUT_MS);
    const over =
      <T>(work: (value: T) => void) =>
      (value: T) => {
        clearTimeout(timer);
        work(value);
      };
    waiting.set(requestId, { resolve: over(resolve), reject: over(reject) });
    const retry = failed.delete(track.id);
    emit('onResolve', { requestId, track: JSON.stringify(track), purpose, retry, isMetered: false });
  });
}

export function resolveStream(id: number, stream: NativeStream): void {
  waiting.get(id)?.resolve(stream);
  waiting.delete(id);
}

export function rejectStream(id: number, code: string, message: string): void {
  waiting.get(id)?.reject(new ResolveError(code, message));
  waiting.delete(id);
}
