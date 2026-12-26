import type { ListeningKind } from '@/db/schema';
import type { Track } from '@/providers/types';
import { selectTrack, type PlayerStore } from '@/store/player';

type Moment = Pick<
  PlayerStore,
  'queue' | 'index' | 'isPlaying' | 'timestamp' | 'status' | 'isStream' | 'similarFrom'
>;

const COUNTS_AS_LISTENED_MS = 30_000;
/** Less than this is not a judgement: the user was only turning over songs. */
const COUNTS_AS_SKIPPED_MS = 1_500;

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
 * A song offered by the app and switched off after a few seconds is news as well.
 */
export function createListeningCounter() {
  let heardMs = 0;
  let isTold = false;

  return (state: Moment, before: Moment, now = Date.now()): Listened | null => {
    const track = selectTrack(before as PlayerStore);
    const hasLeft = selectTrack(state as PlayerStore)?.id !== track?.id;
    const hasEnded = state.status === 'ended' && before.status !== 'ended';
    const hasNewTime = state.timestamp !== before.timestamp;
    if (before.isPlaying && (hasLeft || hasEnded || hasNewTime)) {
      heardMs += Math.max(0, (hasNewTime ? state.timestamp : now) - before.timestamp);
    }
    const hasPaused = before.isPlaying && !state.isPlaying;
    if (!hasLeft && !hasEnded && !hasPaused) return null;

    const result = !isTold && track ? { track, heardMs } : null;
    if (hasLeft || hasEnded) {
      heardMs = 0;
      isTold = false;
    }
    if (!result) return null;
    const enough = Math.min(COUNTS_AS_LISTENED_MS, result.track.durationMs / 2 || COUNTS_AS_LISTENED_MS);
    const isOffered = before.isStream || (before.similarFrom !== null && before.index >= before.similarFrom);
    if (result.heardMs >= enough) {
      isTold = !hasLeft && !hasEnded;
      return { ...result, kind: isOffered ? 'offered' : 'chosen' };
    }
    return isOffered && hasLeft && result.heardMs >= COUNTS_AS_SKIPPED_MS
      ? { ...result, kind: 'skipped' }
      : null;
  };
}
