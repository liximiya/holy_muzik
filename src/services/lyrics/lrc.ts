import type { SongWords } from '@/providers/types';

export type Library = 'youtube' | 'lrclib' | 'netease';

export interface TimedText {
  /** LRC text with timestamps. */
  synced: string;
  /** They are those of the original, stretched for a slower or faster edit. Not known for a text saved earlier. */
  isStretched?: boolean;
}

export interface RawLyrics extends Omit<TimedText, 'synced'> {
  synced: string | null;
  plain: string | null;
  instrumental: boolean;
  /** Texts with other timestamps: whoever has added them did not agree with the first one. */
  others?: TimedText[];
  /** Whose words they are. Not known for those that were saved earlier. */
  library?: Library;
  /** How long the recording is that they were looked for. */
  soundMs?: number | null;
  /** The app has listened to the song and knows that they are in their place. */
  isHeard?: boolean;
  /** The user has moved the words by hand: they come later by so much. */
  shiftMs?: number;
}

export interface LyricLine {
  timeMs: number;
  /** Empty for an instrumental break. */
  text: string;
}

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
/** Per-word timings of the "enhanced" format; lines are enough for us. */
const WORD_TAG = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

/** A silent gap shorter than this is just the singer breathing. */
const MIN_BREAK_MS = 5_000;

function toMs(minutes: string, seconds: string, fraction: string | undefined): number {
  // ".5" = 500 ms, ".52" = 520 ms, ".524" = 524 ms
  const ms = fraction ? Number(fraction.padEnd(3, '0')) : 0;
  return Number(minutes) * 60_000 + Number(seconds) * 1000 + ms;
}

/**
 * Parses LRC. Handles repeated lines written once (`[00:10.00][01:10.00]text`),
 * the `[offset:±ms]` tag, enhanced word tags, Windows line endings and lines out
 * of order. Returns an empty array if there is nothing with a timestamp.
 */
export function parseLrc(source: string): LyricLine[] {
  const offset = Number(source.match(/^\s*\[offset:\s*([+-]?\d+)\s*\]/im)?.[1] ?? 0);
  const lines: LyricLine[] = [];

  for (const row of source.split(/\r?\n/)) {
    const times = [...row.matchAll(TIME_TAG)];
    if (times.length === 0) continue;
    const text = row.replace(TIME_TAG, '').replace(WORD_TAG, '').replace(/\s+/g, ' ').trim();
    for (const [, minutes = '0', seconds = '0', fraction] of times) {
      // A positive offset means the lyrics must appear earlier.
      lines.push({ timeMs: Math.max(0, toMs(minutes, seconds, fraction) - offset), text });
    }
  }
  lines.sort((a, b) => a.timeMs - b.timeMs);
  if (lines.every((line) => line.text === '')) return [];

  const result: LyricLine[] = [];
  const first = lines[0];
  if (first && first.text !== '' && first.timeMs >= MIN_BREAK_MS) {
    result.push({ timeMs: 0, text: '' });
  }
  lines.forEach((line, index) => {
    if (line.text === '') {
      const next = lines[index + 1];
      const isBreak = next === undefined || next.timeMs - line.timeMs >= MIN_BREAK_MS;
      if (!isBreak || result[result.length - 1]?.text === '') return;
    }
    result.push(line);
  });
  while (result[result.length - 1]?.text === '') result.pop();
  return result;
}

/** The lines at their moments, moved as the user has asked for. */
export function linesOf({ synced, shiftMs = 0 }: Pick<RawLyrics, 'synced' | 'shiftMs'>): LyricLine[] {
  const lines = synced ? parseLrc(synced) : [];
  if (shiftMs === 0) return lines;
  return lines.map(({ timeMs, text }) => ({ timeMs: Math.max(0, timeMs + shiftMs), text }));
}

function timeTag(ms: number): string {
  const pad = (value: number, length: number) => String(value).padStart(length, '0');
  return `[${pad(Math.floor(ms / 60_000), 2)}:${pad(Math.floor(ms / 1000) % 60, 2)}.${pad(ms % 1000, 3)}]`;
}

/** Moves every timestamp: `ratio` is for a song played slower or faster, `shiftMs` for one that begins later. */
export function moveLrc(source: string, ratio: number, shiftMs = 0): string {
  if (ratio === 1 && shiftMs === 0) return source;
  return source.replace(TIME_TAG, (_, minutes: string, seconds: string, fraction?: string) =>
    timeTag(Math.max(0, Math.round(toMs(minutes, seconds, fraction) * ratio + shiftMs))),
  );
}

export function writeLrc(lines: readonly LyricLine[]): string {
  return lines.map(({ timeMs, text }) => timeTag(timeMs) + text).join('\n');
}

/** Lines of a service that has a format of its own; `null` if there are none. */
export function toLrc(lines: SongWords['lines']): string | null {
  if (lines.length === 0) return null;
  return lines
    .flatMap(({ startMs, endMs, text }, index) => {
      const next = lines[index + 1];
      const row = `${timeTag(startMs)}${text}`;
      // The singer has fallen silent before the next line.
      return next && next.startMs - endMs >= MIN_BREAK_MS ? [row, timeTag(endMs)] : [row];
    })
    .join('\n');
}

/** Index of the line being sung, or -1 before the first one. */
export function activeLineIndex(lines: LyricLine[], positionMs: number): number {
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const line = lines[middle];
    if (line && line.timeMs <= positionMs) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}
