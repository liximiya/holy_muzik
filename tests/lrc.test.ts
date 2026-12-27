import { describe, expect, it } from 'vitest';

import { activeLineIndex, linesOf, parseLrc } from '@/services/lyrics/lrc';

describe('parseLrc', () => {
  it('reads all timestamp precisions', () => {
    expect(parseLrc('[00:01]a\n[00:02.5]b\n[00:03.52]c\n[00:04.524]d\n[00:05:10]e')).toEqual([
      { timeMs: 1000, text: 'a' },
      { timeMs: 2500, text: 'b' },
      { timeMs: 3520, text: 'c' },
      { timeMs: 4524, text: 'd' },
      { timeMs: 5100, text: 'e' },
    ]);
  });
  it('unfolds repeated lines and sorts them', () => {
    expect(parseLrc('[00:03.00][00:01.00]chorus\r\n[00:02.00]verse').map((line) => line.text)).toEqual([
      'chorus',
      'verse',
      'chorus',
    ]);
  });
  it('skips metadata, applies the offset, strips word tags', () => {
    const lines = parseLrc('[ar:Someone]\n[offset:500]\n[00:02.00]<00:02.00>two <00:02.40>words');
    expect(lines).toEqual([{ timeMs: 1500, text: 'two words' }]);
  });
  it('keeps long pauses, drops short ones and trailing silence', () => {
    const lines = parseLrc('[00:01.00]a\n[00:02.00]\n[00:03.00]b\n[00:05.00]\n[00:30.00]c\n[00:40.00]');
    expect(lines.map((line) => line.text)).toEqual(['a', 'b', '', 'c']);
  });
  it('shows a pause before a late first line', () => {
    expect(parseLrc('[00:20.00]late')[0]).toEqual({ timeMs: 0, text: '' });
  });
  it('returns nothing for plain text', () => {
    expect(parseLrc('just words\nwithout time')).toEqual([]);
    expect(parseLrc('')).toEqual([]);
  });
});

describe('activeLineIndex', () => {
  const lines = [1000, 2000, 3000].map((timeMs) => ({ timeMs, text: 'x' }));
  it.each([
    [0, -1],
    [1000, 0],
    [1999, 0],
    [2500, 1],
    [999_999, 2],
  ])('at %i ms → %i', (position, index) => expect(activeLineIndex(lines, position)).toBe(index));
  it('survives an empty list', () => expect(activeLineIndex([], 100)).toBe(-1));
});

describe('linesOf', () => {
  const synced = '[00:01.00]a\n[00:03.00]b';
  const times = (shiftMs?: number) => linesOf({ synced, shiftMs }).map(({ timeMs }) => timeMs);
  it('leaves the words where they are until the user moves them', () => {
    expect(times()).toEqual([1000, 3000]);
    expect(times(0)).toEqual([1000, 3000]);
  });
  it('moves them both ways, but never before the song', () => {
    expect(times(700)).toEqual([1700, 3700]);
    expect(times(-1400)).toEqual([0, 1600]);
  });
  it('has nothing to show for words without timestamps', () => {
    expect(linesOf({ synced: null, shiftMs: 500 })).toEqual([]);
  });
});
