import { describe, expect, it } from 'vitest';

import type { Track } from '@/providers/types';
import { nextAtHand, without } from '@/services/player/queue';

const song = (id: string): Track => ({
  id,
  source: 'local',
  sourceId: id,
  title: id,
  artist: '',
  durationMs: 1,
});
const place = (songs: string, index: number, similarFrom: number | null = null) => ({
  queue: [...songs].map(song),
  index,
  similarFrom,
});
const drop = (gone: string, ...where: Parameters<typeof place>) => {
  const left = without(new Set(gone), place(...where));
  return left && { ...left, queue: left.queue.map(({ id }) => id).join('') };
};

describe('a queue some songs of which are gone', () => {
  it('does not change if they were not in it', () => {
    expect(drop('xy', 'abc', 1)).toBeNull();
  });

  it('goes on with the present song, wherever the others stood', () => {
    expect(drop('ad', 'abcd', 2)).toMatchObject({ queue: 'bc', index: 1, goesOn: true, isOver: false });
    expect(drop('a', 'aabac', 2)).toMatchObject({ queue: 'bc', index: 0, goesOn: true });
  });

  it('passes to the next song that stays', () => {
    expect(drop('bc', 'abcd', 1)).toMatchObject({ queue: 'ad', index: 1, goesOn: false, isOver: false });
    expect(drop('ab', 'abcd', 0)).toMatchObject({ queue: 'cd', index: 0, goesOn: false, isOver: false });
  });

  it('stands at the beginning when nothing follows', () => {
    expect(drop('d', 'abcd', 3)).toMatchObject({ queue: 'abc', index: 0, goesOn: false, isOver: true });
    expect(drop('a', 'a', 0)).toMatchObject({ queue: '', index: 0, isOver: true });
  });

  it('remembers where the songs of the app begin', () => {
    expect(drop('a', 'abcd', 1, 2)).toMatchObject({ similarFrom: 1 });
    expect(drop('cd', 'abcd', 0, 2)).toMatchObject({ similarFrom: 2 });
    expect(drop('a', 'abcd', 1)).toMatchObject({ similarFrom: null });
  });
});

describe('the next song without a connection', () => {
  const { queue } = place('abcd', 0);
  const next = (index: number, atHand: string, isRepeated = false) =>
    nextAtHand(queue, index, isRepeated, ({ id }) => atHand.includes(id));

  it('is the first of those that follow', () => {
    expect(next(0, 'cd')).toBe(2);
    expect(next(0, 'a')).toBe(-1);
    expect(next(3, 'ab')).toBe(-1);
  });

  it('is looked for from the beginning if the queue is repeated', () => {
    expect(next(3, 'ab', true)).toBe(0);
    expect(next(1, 'b', true)).toBe(-1);
  });
});
