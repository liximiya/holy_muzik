import type { ListeningKind } from '@/db/schema';
import type { Track } from '@/providers/types';
import { selectTrack, type PlayerStore } from '@/store/player';

type Moment = Pick<
  PlayerStore,
  | 'queue'
  | 'index'
  | 'isPlaying'
  | 'wantsToPlay'
  | 'timestamp'
  | 'status'
  | 'isStream'
  | 'isOffered'
  | 'similarFrom'
>;

const COUNTS_AS_LISTENED_MS = 30_000;
/** Whoever leaves a song sooner has not even looked at it: they are on the way to another one. */
const COUNTS_AS_SKIPPED_MS = 1_200;

export interface Listened {
  track: Track;
  heardMs: number;
  kind: ListeningKind;
}

/**
 * Measures how long each track has really been heard: pauses and seeks do not count.
 * Watches every change of the store, so it does not matter how a track was left.
 * Returns the track once: when it is over or put on pause after having been heard long enough
 * (the app may be closed during the pause). Otherwise null.
 * A song offered by the app and passed over is news as well: often the name of it is enough.
 */
export function createListeningCounter() {
  let heardMs = 0;
  let isTold = false;
  /** Since when the track has been the current one. */
  let since = 0;

  return (state: Moment, before: Moment, now = Date.now()): Listened | null => {
    const track = selectTrack(before as PlayerStore);
    const hasLeft = selectTrack(state as PlayerStore)?.id !== track?.id;
    const hasEnded = state.status === 'ended' && before.status !== 'ended';
    const hasNewTime = state.timestamp !== before.timestamp;
    const time = hasNewTime ? state.timestamp : now;
    if (before.isPlaying && (hasLeft || hasEnded || hasNewTime)) {
      heardMs += Math.max(0, time - before.timestamp);
    }
    const hasPaused = before.isPlaying && !state.isPlaying;
    if (!hasLeft && !hasEnded && !hasPaused) return null;

    const result = !isTold && track ? { track, heardMs } : null;
    // To go back or to put on another list says nothing about the song that was left.
    const isPassedOver =
      hasLeft &&
      before.wantsToPlay &&
      state.queue === before.queue &&
      state.index > before.index &&
      time - since >= COUNTS_AS_SKIPPED_MS;
    if (hasLeft || hasEnded) {
      heardMs = 0;
      isTold = false;
      since = time;
    }
    if (!result) return null;
    const enough = Math.min(COUNTS_AS_LISTENED_MS, result.track.durationMs / 2 || COUNTS_AS_LISTENED_MS);
    const isOffered =
      before.isStream ||
      before.isOffered ||
      (before.similarFrom !== null && before.index >= before.similarFrom);
    if (result.heardMs >= enough) {
      isTold = !hasLeft && !hasEnded;
      return { ...result, kind: isOffered ? 'offered' : 'chosen' };
    }
    return isOffered && isPassedOver ? { ...result, kind: 'skipped' } : null;
  };
}
