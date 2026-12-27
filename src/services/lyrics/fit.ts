import { parseLrc, type Library, type LyricLine, type TimedText } from './lrc';

/** So many times a second the ear says how probable it is that a line begins. */
export const PER_SECOND = 50;
/** It answers in logarithms, and so many steps of its scale are one unit. */
export const STEPS = 16;

/** The words are never further away from their place than this. */
const REACH = 2.5 * PER_SECOND;
/** Two places closer to each other than this are the same one. */
const NEAR = 12;
/** Fewer lines than this fit anywhere. */
const LINES = 4;

/** No single moment may decide the whole matter. */
const MOST = 3;
/** How much one line says, compared with the habits of the libraries. */
const STRENGTH = 0.15;

export interface Text extends TimedText {
  library: Library;
}

/** A text moved to where its lines follow the voice best. */
export interface Placed {
  lines: LyricLine[];
  /** How well they follow it there: a logarithm, to be compared with that of the other texts. */
  value: number;
  /** They follow it well, and nowhere else as well as there. */
  isClear: boolean;
}

/**
 * How far the words of a library usually are from the voice, in seconds: `share` of its texts were
 * timed with care and lie around `middle`, the others may be anywhere.
 */
const HABITS: Record<Library, { share: number; middle: number; spread: number; trust: number }> = {
  youtube: { share: 0.7, middle: 0.04, spread: 0.1, trust: 0 },
  netease: { share: 0.5, middle: 0.06, spread: 0.15, trust: -0.5 },
  lrclib: { share: 0.45, middle: 0.06, spread: 0.15, trust: -0.5 },
};

/** Puts a text where the voice is. Null if it is too short for that. `longer` is known for edits only. */
export function place(text: Text, odds: Float32Array, longer?: number): Placed | null {
  // The silence before the first line is found again whenever the words are read.
  const lines = parseLrc(text.synced).filter((line, index) => line.text || index > 0);
  const starts = lines.filter((line) => line.text).map(({ timeMs }) => (timeMs / 1000) * PER_SECOND);
  const shifts = shiftsOf(text.library);
  const speeds = longer === undefined ? [{ ratio: 1, habit: 0 }] : speedsOf(longer, text.isStretched);
  let best: (ReturnType<typeof tryOn> & { ratio: number }) | undefined;
  for (const { ratio, habit } of speeds) {
    const found = tryOn(starts, ratio, odds, shifts);
    if (!found) continue;
    const value = found.value + habit;
    if (!best || value > best.value) best = { ...found, ratio, value };
  }
  if (!best) return null;
  const { ratio, shiftMs, value, isClear } = best;
  return { lines: lines.map((line) => ({ ...line, timeMs: line.timeMs * ratio + shiftMs })), value, isClear };
}

export const bell = (away: number, width: number) => Math.exp(-((away / width) ** 2) / 2) / width;

/** How much slower than its words a song may be, in thousandths of the right answer. */
const SPEEDS = [0, 1, 2, 3, 4, 6, 8, 10, 12, 14, 17, 20].flatMap((step) => (step ? [-step, step] : [0]));

/**
 * The words of a sped up or slowed song were either made for it, or they are those of the original,
 * stretched by as much as the one is longer than the other. The lengths that libraries know are
 * rounded: the real one is `longer` by so much, and that of the original can be a bit wrong too.
 */
function speedsOf(longer: number, isStretched?: boolean): { ratio: number; habit: number }[] {
  const own = isStretched === undefined ? 0.3 : isStretched ? 0 : 0.9;
  return [1, ...SPEEDS.map((step) => longer + step / 1000)].map((ratio) => {
    const stretched = (bell(ratio - longer, 0.002) + bell(ratio - longer, 0.008)) / 2;
    return { ratio, habit: Math.log(own * bell(ratio - 1, 0.0005) + (1 - own) * stretched) };
  });
}

/** How much more probable the beginning of a line is at each moment than anywhere else in the song. */
export function oddsOf(ear: Uint8Array): Float32Array {
  const odds = Float32Array.from(ear, (value) => value / STEPS);
  const usual = Math.log(odds.reduce((sum, value) => sum + Math.exp(value), 0) / odds.length);
  return odds.map((value) => Math.min(MOST, Math.max(-MOST, value - usual)));
}

function tryOn(starts: readonly number[], ratio: number, odds: Float32Array, shifts: Float32Array) {
  const moments = starts.map((start) => Math.round(start * ratio)).filter((start) => start < odds.length);
  if (moments.length < LINES) return null;
  const values = shifts.map((habit, index) => {
    let sum = 0;
    for (const moment of moments) sum += odds[moment + index - REACH] ?? 0;
    return STRENGTH * sum + habit;
  });
  const value = Math.max(...values);
  const top = values.indexOf(value);
  const other = Math.max(...values.filter((_, index) => Math.abs(index - top) > NEAR));
  const each = (value - shifts[top]!) / STRENGTH / moments.length;
  return { value, shiftMs: ((top - REACH) * 1000) / PER_SECOND, isClear: value - other > 3 && each > -0.25 };
}

/** The logarithm of how usual it is for the words of a library to be so far away, for every shift. */
function shiftsOf(library: Library): Float32Array {
  const { share, middle, spread, trust } = HABITS[library];
  return Float32Array.from({ length: 2 * REACH + 1 }, (_, index) => {
    const seconds = (index - REACH) / PER_SECOND;
    return Math.log(share * bell(seconds - middle, spread) + (1 - share) * bell(seconds, 0.8)) + trust;
  });
}
