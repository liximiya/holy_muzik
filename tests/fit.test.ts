import { describe, expect, it } from 'vitest';

import { oddsOf, PER_SECOND, place, type Placed, type Text } from '@/services/lyrics/fit';

import { earOf, lrcOf, STARTS } from './song';

const text = (starts: readonly number[], library: Text['library'] = 'youtube'): Text => ({
  library,
  synced: lrcOf(starts),
});

/** How far from the voice the line is that is the furthest away. */
const awayOf = (placed: Placed | null, sung = STARTS) => {
  const lines = placed?.lines.filter(({ text }) => text) ?? [];
  if (lines.length !== sung.length) return Infinity;
  return Math.max(...lines.map(({ timeMs }, index) => Math.abs(timeMs - sung[index]! * 1000)));
};

describe('place', () => {
  const odds = oddsOf(earOf(STARTS));

  it('leaves the words that are in their place there', () => {
    const found = place(text(STARTS), odds);
    expect(awayOf(found)).toBeLessThanOrEqual(60);
    expect(found?.isClear).toBe(true);
  });
  it.each([0.8, -1.4, 2])('moves those that are %d seconds away', (away) => {
    const found = place(text(STARTS.map((start) => start - away)), odds);
    expect(awayOf(found)).toBeLessThanOrEqual(60);
    expect(found?.isClear).toBe(true);
  });
  it('values a text whose lines follow the voice more, whatever library it comes from', () => {
    const careless = STARTS.map((start, index) => start + ((index * 7) % 5) * 0.4 - 0.8);
    const careful = STARTS.map((start) => start + 0.5);
    expect(place(text(careful, 'lrclib'), odds)!.value).toBeGreaterThan(
      place(text(careless), odds)!.value + 3,
    );
  });
  it('does not move the words when the voice cannot be told from the music', () => {
    const noise = Uint8Array.from({ length: 90 * PER_SECOND }, (_, now) => 100 + 30 * Math.sin(now * 0.9));
    const found = place(text(STARTS), oddsOf(noise));
    expect(found?.isClear).toBe(false);
    expect(awayOf(found)).toBeLessThanOrEqual(200);
    expect(place(text(STARTS), oddsOf(new Uint8Array(90 * PER_SECOND)))?.isClear).toBe(false);
  });
  it.each([
    ['by its length', 0.993, 1 / 1.007],
    ['by the voice if the length is of no help', 1, 1 / 1.0075],
    ['and leaves it as it is if the words were made for this edit', 0.993, 1],
  ])('finds out how fast an edit is: %s', (_, longer, ratio) => {
    const sung = STARTS.map((start) => start * 0.8);
    const found = place(text(sung.map((start) => start / ratio)), oddsOf(earOf(sung)), longer);
    expect(awayOf(found, sung)).toBeLessThanOrEqual(120);
    expect(found?.isClear).toBe(true);
  });
  it('has nothing to say about a few words', () => {
    expect(place(text([1, 2, 3]), odds)).toBeNull();
  });
});
