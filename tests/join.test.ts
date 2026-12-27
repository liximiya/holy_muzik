import { describe, expect, it } from 'vitest';

import { oddsOf, place, type Placed, type Text } from '@/services/lyrics/fit';
import { join } from '@/services/lyrics/join';

import { earOf, lrcOf, STARTS } from './song';

const odds = oddsOf(earOf(STARTS));
const text = (synced: string, library: Text['library'] = 'youtube') =>
  place({ library, synced }, odds) as Placed;
/** Words of somebody who was wrong by `by` seconds about every fourth line, beginning with the `first`. */
const careless = (first: number, by: number) =>
  lrcOf(STARTS.map((start, index) => (index % 4 === first ? start + by : start)));
const awayOf = ({ lines }: Pick<Placed, 'lines'>) =>
  lines.filter((line) => line.text).map(({ timeMs }, index) => Math.abs(timeMs - STARTS[index]! * 1000));

describe('join', () => {
  it('puts every line where most of the libraries and the ear have it', () => {
    const texts = [
      text(careless(1, 0.9)),
      text(careless(2, -0.8), 'lrclib'),
      text(careless(3, 1.1), 'netease'),
    ];
    for (const one of texts) expect(Math.max(...awayOf(one))).toBeGreaterThan(700);
    const joined = join([texts[0]!, texts[1]!, texts[2]!], odds);
    expect(Math.max(...awayOf(joined))).toBeLessThan(130);
    expect(joined.isClear).toBe(true);
  });

  it('keeps the words of the first one, even if the others have been more careful', () => {
    const loud = lrcOf(STARTS).toUpperCase().replace(/ OF/g, ', OF');
    const joined = join([text(careless(1, 1)), text(loud, 'netease')], odds);
    expect(joined.lines[0]?.text).toBe('line number 0 of it');
    expect(Math.max(...awayOf(joined))).toBeLessThan(200);
  });

  it('takes the words of the best one if the first ones are about something else', () => {
    const translated = careless(1, 1.4).replace(/line number (\d+)/g, 'строка номер $1');
    const joined = join([text(translated), text(lrcOf(STARTS), 'lrclib')], odds);
    expect(joined.lines[0]?.text).toBe('line number 0 of it');
  });

  it('takes the words of the next one if those of the first are too far from their place', () => {
    /** Every line begins in its own way: "aaaaaa of it", "bbbbbb of it". */
    const own = (synced: string) =>
      synced.replace(/line number (\d+)/g, (_, number) => String.fromCharCode(97 + Number(number)).repeat(6));
    const far = own(lrcOf(STARTS.map((start) => start + 9))).replace(/of/g, 'far');
    const loud = own(lrcOf(STARTS)).toUpperCase();
    const joined = join([text(far), text(own(careless(2, 0.8)), 'lrclib'), text(loud, 'netease')], odds);
    expect(joined.lines[0]?.text).toBe('aaaaaa of it');
    expect(Math.max(...awayOf(joined))).toBeLessThan(200);
  });

  it('moves a break together with the line before it, and nothing overtakes anything', () => {
    const [first = '', ...rest] = careless(1, 0.9).split('\n');
    const joined = join(
      [text([first, '[00:14.00]', ...rest].join('\n')), text(lrcOf(STARTS), 'lrclib')],
      odds,
    );
    const times = joined.lines.map(({ timeMs }) => timeMs);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(join([text(lrcOf(STARTS))], odds).lines).toHaveLength(STARTS.length);
  });
});
