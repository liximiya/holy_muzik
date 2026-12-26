import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Track } from '@/providers/types';

vi.mock('expo-haptics', () => ({ AndroidHaptics: {}, performAndroidHapticsAsync: async () => undefined }));

const { choose, chooseAll, chosenIn, stopChoosing, toggleChosen, useChoice } = await import('@/store/choice');

const tracks: Track[] = [...'abcdef'].map((letter) => ({
  id: letter,
  source: 'deezer',
  sourceId: letter,
  title: letter,
  artist: letter,
  durationMs: 1000,
}));
const list = { tracks, title: 'Liked' };
const chosen = () =>
  chosenIn(useChoice.getState())
    .map(({ id }) => id)
    .join('');

describe('choice of several songs', () => {
  beforeEach(stopChoosing);

  it('begins with a long press and goes on with taps', () => {
    expect(chosen()).toBe('');
    choose(list, 4);
    toggleChosen('b');
    toggleChosen('a');
    // As they stand in the list, whatever was touched first.
    expect(chosen()).toBe('abe');
    toggleChosen('b');
    expect(chosen()).toBe('ae');
  });

  it('takes everything between two long presses', () => {
    choose(list, 1);
    choose(list, 3);
    expect(chosen()).toBe('bcd');
    toggleChosen('f');
    choose(list, 4);
    expect(chosen()).toBe('bcdef');
    choose(list, 0);
    expect(chosen()).toBe('abcdef');
  });

  it('ends together with its last song', () => {
    choose(list, 2);
    toggleChosen('c');
    expect(useChoice.getState().list).toBeNull();
  });

  it('takes the whole list, and one can still leave songs out', () => {
    choose(list, 2);
    chooseAll();
    expect(chosen()).toBe('abcdef');
    toggleChosen('d');
    expect(chosen()).toBe('abcef');
  });

  it('survives a change of the list', () => {
    choose(list, 0);
    choose({ ...list, tracks: tracks.slice(1) }, 1);
    expect(chosen()).toBe('c');
    stopChoosing();
    chooseAll();
    expect(chosen()).toBe('');
  });
});
