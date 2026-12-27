import { PER_SECOND, STEPS } from '@/services/lyrics/fit';

/** Moments at which somebody begins to sing, as uneven as in a real song. */
export const STARTS = [
  12, 15.1, 18.4, 21.2, 27, 30.3, 33.1, 36.6, 44, 47.2, 50.1, 53.5, 61, 64.4, 67.3, 70.2,
];

/** What the ear answers: a line begins at these moments most probably, and now and then it is wrong. */
export function earOf(starts: readonly number[], seconds = 90): Uint8Array {
  const wrong = [5.3, 24, 40.6, 57.2, 75.5, 82];
  const peak = (time: number, at: number) => Math.exp(-(((time - at) / 0.08) ** 2) / 2);
  return Uint8Array.from({ length: seconds * PER_SECOND }, (_, now) => {
    const time = now / PER_SECOND;
    const right = Math.max(0, ...starts.map((start) => peak(time, start)));
    const noise = 0.5 * Math.sin(now * 1.7) + 0.4 * Math.sin(now * 0.31);
    return (3 + noise + 5 * Math.max(right, ...wrong.map((at) => peak(time, at)))) * STEPS;
  });
}

export const lrcOf = (starts: readonly number[]): string =>
  starts
    .map((start, index) => {
      const time = `${String(Math.floor(start / 60)).padStart(2, '0')}:${(start % 60).toFixed(2).padStart(5, '0')}`;
      return `[${time}]line number ${index} of it`;
    })
    .join('\n');
