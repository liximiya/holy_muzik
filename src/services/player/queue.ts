import type { Track } from '@/providers/types';

interface Place {
  queue: readonly Track[];
  index: number;
  similarFrom: number | null;
}

interface Left {
  queue: Track[];
  index: number;
  similarFrom: number | null;
  /** The present song is still there and may go on. */
  goesOn: boolean;
  /** Nothing follows the song that is gone: the queue stands at its beginning again. */
  isOver: boolean;
}

/** What is left of a queue without some songs, or null if none of them was there. */
export function without(ids: ReadonlySet<string>, { queue, index, similarFrom }: Place): Left | null {
  const stays = ({ id }: Track) => !ids.has(id);
  const kept = queue.filter(stays);
  if (kept.length === queue.length) return null;
  const before = (at: number) => queue.slice(0, at).filter(stays).length;
  const present = queue[index];
  const goesOn = present !== undefined && stays(present);
  const next = before(index);
  const isOver = !goesOn && next >= kept.length;
  return {
    queue: kept,
    index: isOver ? 0 : next,
    similarFrom: similarFrom === null ? null : before(similarFrom),
    goesOn,
    isOver,
  };
}

/** The place of the next song that is at hand, or -1. In a circle, if the queue is being repeated. */
export function nextAtHand(
  queue: readonly Track[],
  index: number,
  isRepeated: boolean,
  isAtHand: (track: Track) => boolean,
): number {
  const later = queue.findIndex((track, place) => place > index && isAtHand(track));
  if (later >= 0 || !isRepeated) return later;
  return queue.findIndex((track, place) => place < index && isAtHand(track));
}
