import { bell, PER_SECOND, type Placed } from './fit';
import type { LyricLine } from './lrc';
import { lettersOf } from './timing';

/** Lines that begin with the same letters at about the same time are the same line. */
const LETTERS = 6;
const SAME_MS = 2000;
/** With fewer lines in common two texts are different words, or one of them is far from its place. */
const ALIKE = 0.4;

/** So many of the moments in a good text are off by `CLOSE` steps at most, the others may be off by `FAR`. */
const SHARE = 0.8;
const CLOSE = 0.25 * PER_SECOND;
const FAR = 2 * PER_SECOND;
/** How much the ear is believed about a single line. */
const STRENGTH = 0.45;

interface Opinion {
  /** The step at which a line begins. */
  at: number;
  share: number;
}

/**
 * Whoever has timed the words of a song was a bit wrong about some of the lines, and everybody about
 * different ones. So all the texts and the ear decide together where each line begins. The words are
 * those of the first text that says the same as the best one: the first ones are written better.
 */
export function join(
  texts: readonly [Placed, ...Placed[]],
  odds: Float32Array,
): Pick<Placed, 'lines' | 'isClear'> {
  const best = texts.reduce((a, b) => (b.value > a.value ? b : a));
  const known = beginningsOf(best);
  const main = texts.find((text) => shareIn(text, known) >= ALIKE) ?? best;

  const shareOf = ({ value }: Placed) => SHARE * Math.exp((value - best.value) / 2);
  const others = texts
    .filter((text) => text !== main)
    .map((text) => ({ beginnings: beginningsOf(text), share: shareOf(text) }));
  let last = 0;
  let change = 0;
  const lines = main.lines.map((line) => {
    if (line.text) {
      const opinions = [{ at: toStep(line.timeMs), share: shareOf(main) }];
      for (const { beginnings, share } of others) {
        const timeMs = sameLine(line, beginnings);
        if (timeMs !== undefined) opinions.push({ at: toStep(timeMs), share });
      }
      change = (decide(opinions, odds) * 1000) / PER_SECOND - line.timeMs;
    }
    // A break begins together with the end of the line before it.
    last = Math.max(last, Math.round(line.timeMs + change));
    return { timeMs: last, text: line.text };
  });
  return { lines, isClear: best.isClear };
}

const toStep = (timeMs: number) => (timeMs / 1000) * PER_SECOND;

const beginning = (text: string) => lettersOf(text).slice(0, LETTERS);

function beginningsOf({ lines }: Placed) {
  return lines.filter(({ text }) => text).map(({ timeMs, text }) => ({ timeMs, letters: beginning(text) }));
}

/** What part of the lines of a text is among these too. */
function shareIn({ lines }: Placed, others: ReturnType<typeof beginningsOf>): number {
  const sung = lines.filter(({ text }) => text);
  return sung.filter((line) => sameLine(line, others) !== undefined).length / sung.length;
}

/** When the same line begins in another text. */
function sameLine(line: LyricLine, others: ReturnType<typeof beginningsOf>): number | undefined {
  const letters = beginning(line.text);
  let found: number | undefined;
  let away = SAME_MS;
  for (const other of others) {
    const gap = Math.abs(other.timeMs - line.timeMs);
    if (gap >= away || other.letters !== letters) continue;
    away = gap;
    found = other.timeMs;
  }
  return found;
}

/** The step that agrees best with all the opinions and with the ear. */
function decide(opinions: readonly Opinion[], odds: Float32Array): number {
  const steps = opinions.map(({ at }) => at);
  const last = Math.max(...steps) + CLOSE;
  let best = 0;
  let most = -Infinity;
  for (let step = Math.floor(Math.min(...steps) - CLOSE); step <= last; step += 1) {
    let value = STRENGTH * (odds[step] ?? 0);
    for (const { at, share } of opinions) {
      value += Math.log(share * bell(step - at, CLOSE) + (1 - share) * bell(step - at, FAR));
    }
    if (value <= most) continue;
    most = value;
    best = step;
  }
  return best;
}
