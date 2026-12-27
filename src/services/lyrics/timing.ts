import type { LyricLine } from './lrc';

/**
 * Anybody can add words to the open library, so some of them are timed carelessly. Those who
 * were careful agree with each other: this is how the wrong ones are told apart.
 */

/** A line is sung at the same moment in both texts if they differ by no more than this. */
const SAME_MS = 700;
/** Shorter lines ("Yeah, yeah") repeat too often to compare by. */
const MIN_LETTERS = 6;
/** With fewer common lines nothing can be said about two texts. */
const MIN_COMMON = 4;
const MIN_AGREEMENT = 0.7;
/** The fastest rap has about eighteen. */
const MAX_LETTERS_PER_SECOND = 28;

/** The moments at which each line is sung. */
export type Timing = ReadonlyMap<string, readonly number[]>;

/** Two libraries may write the same line with other capitals, commas and spaces. */
export function lettersOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

export function timingOf(lines: readonly LyricLine[]): Timing {
  const timing = new Map<string, number[]>();
  for (const { text, timeMs } of lines) {
    const key = lettersOf(text);
    if (key.length < MIN_LETTERS) continue;
    const times = timing.get(key);
    if (times) times.push(timeMs);
    else timing.set(key, [timeMs]);
  }
  return timing;
}

/** Whether two texts of one song would light up together. Undefined if they have too little in common. */
export function agree(a: Timing, b: Timing): boolean | undefined {
  let common = 0;
  let close = 0;
  for (const [line, times] of a) {
    const others = b.get(line);
    if (!others) continue;
    for (const time of times) {
      common += 1;
      if (others.some((other) => Math.abs(other - time) <= SAME_MS)) close += 1;
    }
  }
  return common < MIN_COMMON ? undefined : close / common >= MIN_AGREEMENT;
}

/** Nobody sings that fast, or after the song has ended (`lengthMs` is 0 if it is not known). */
export function isSingable(lines: readonly LyricLine[], lengthMs: number): boolean {
  const last = lines[lines.length - 1];
  if (!last || (lengthMs > 0 && last.timeMs > lengthMs + 1000)) return false;
  const speeds = lines
    .flatMap(({ text, timeMs }, index) => {
      const next = lines[index + 1];
      return text && next ? [(text.length * 1000) / Math.max(1, next.timeMs - timeMs)] : [];
    })
    .sort((a, b) => a - b);
  return (speeds[speeds.length >> 1] ?? 0) <= MAX_LETTERS_PER_SECOND;
}
