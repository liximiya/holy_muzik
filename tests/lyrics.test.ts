import { describe, expect, it } from 'vitest';

import { pick, readings } from '@/services/lyrics/choose';
import { parseLrc, moveLrc } from '@/services/lyrics/lrc';
import { agree, isSingable, timingOf } from '@/services/lyrics/timing';

const song = (artist: string, title: string, seconds: number) => ({
  artist,
  title,
  durationMs: seconds * 1000,
});
const row = (artist: string, title: string, seconds: number, synced: string | null, plain = 'words') => ({
  ...song(artist, title, seconds),
  synced,
  plain,
  instrumental: false,
});
const LINE = '[00:10.00] line';

describe('readings', () => {
  it('takes the names out of the title of an upload', () => {
    const [first, second] = readings(song('TheWeekndVEVO', 'The Weeknd - Starboy (Official Video)', 230));
    expect(first).toMatchObject({ artist: 'The Weeknd', title: 'Starboy' });
    expect(second).toMatchObject({ artist: 'TheWeekndVEVO', title: 'The Weeknd - Starboy' });
  });
  it('leaves the main artist', () => {
    const found = readings(song('MACAN & Jakone', 'Темнота друг молодежи (feat. X)', 170));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject(song('MACAN', 'Темнота друг молодежи', 170));
  });
});

describe('pick', () => {
  it('finds the song whatever alphabet it is written in', () => {
    const found = pick(song('Jah Khalib', 'Medina', 222), [row('Jah Khalib', 'Медина', 222, LINE)]);
    expect(found?.synced).toBe(LINE);
    expect(pick(song('макан', 'Май', 200), [row('MACAN', 'Май', 201, LINE)])?.synced).toBe(LINE);
  });
  it('prefers lines in time with the music, and never takes those of another edit', () => {
    const rows = [row('Kino', 'Песня', 300, LINE), row('Kino', 'Песня', 203, '[00:12.00] line')];
    expect(pick(song('Кино', 'Песня', 200), rows)?.synced).toBe('[00:12.00] line');
    expect(pick(song('Кино', 'Песня', 250), rows)).toMatchObject({ synced: null, plain: 'words' });
  });
  it('does not take the words of a namesake', () => {
    expect(pick(song('Marshmello', 'Numb', 200), [row('Linkin Park', 'Numb', 200, LINE)])).toBeNull();
    expect(pick(song('Adele', 'Hello', 200), [row('Adele', 'Hello Juliet', 200, LINE)])).toBeNull();
  });
  it('stretches the time for a slowed song', () => {
    const found = pick(song('MACAN', 'Май (slowed)', 240), [row('MACAN', 'Май', 200, LINE)]);
    expect(found?.synced).toBe('[00:12.000] line');
    expect(pick(song('MACAN', 'Май', 240), [row('MACAN', 'Май', 200, LINE)])?.synced).toBeNull();
  });
  it('takes the mean of rounded lengths, and not the words of another edit', () => {
    const wanted = song('MACAN', 'Май (sped up)', 100);
    const rows = [
      row('MACAN', 'Май', 124, LINE),
      row('MACAN', 'Май', 125, LINE),
      row('MACAN', 'Май', 126, LINE),
      row('MACAN', 'Май', 180, '[00:50.00] line'),
    ];
    expect(pick(wanted, rows)?.synced).toBe('[00:08.000] line');
  });
  it('remembers that the song is faster after its title has been cleaned', () => {
    const [wanted] = readings(song('Theroux, venexide', 'пойдем со мною (sped up)', 125));
    const found = pick(wanted!, [row('vers1zee, theroux', 'пойдем со мною', 156.25, LINE)]);
    expect(wanted!.title).toBe('пойдем со мною');
    expect(found).toMatchObject({ synced: '[00:08.000] line', isStretched: true });
  });
});

/** A song of twelve lines, one every `step` seconds. */
const sung = (from: number, step = 4, count = 12) =>
  Array.from({ length: count }, (_, index) => {
    const seconds = from + index * step;
    const time = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${(seconds % 60).toFixed(2).padStart(5, '0')}`;
    return `[${time}] a line of the song, number ${index}`;
  }).join('\n');

describe('vote', () => {
  const wanted = song('MiyaGi', 'I Got Love', 276);
  const by = (seconds: number, synced: string, title = 'I Got Love') =>
    row('MiyaGi & Эндшпиль', title, seconds, synced);

  it('does not believe one careless text against many, even if its length fits best', () => {
    const careless = sung(9, 1.9);
    const found = pick(wanted, [
      by(276, careless),
      by(277, sung(9.3)),
      by(277.4, sung(9.2)),
      by(275, sung(9.5)),
    ]);
    expect(found).toMatchObject({ synced: sung(9.3), others: [{ synced: careless }] });
  });
  it('keeps one text of every other opinion', () => {
    expect(pick(wanted, [by(276, sung(9))])).toMatchObject({ synced: sung(9), others: [] });
    const halves = [by(276, sung(9)), by(276, sung(9.1)), by(276, sung(10.6)), by(276, sung(10.7))];
    expect(pick(wanted, halves)).toMatchObject({ synced: sung(9), others: [{ synced: sung(10.6) }] });
  });
  it('does not let another edit outvote the right one, however many have added it', () => {
    const edit = Array.from({ length: 12 }, () => by(190, sung(1)));
    const found = pick(wanted, [...edit, by(276, sung(18)), by(277, sung(18.2))]);
    expect(found).toMatchObject({ synced: sung(18), others: [] });
  });
  it('throws away what nobody could sing', () => {
    expect(pick(wanted, [by(276, sung(9, 0.5))])).toMatchObject({ synced: null, plain: 'words' });
    expect(pick(wanted, [by(276, sung(9, 30))])).toMatchObject({ synced: null, plain: 'words' });
  });
  it('compares texts by the moments of their common lines', () => {
    const timing = (text: string) => timingOf(parseLrc(text));
    expect(agree(timing(sung(9)), timing(sung(9.4)))).toBe(true);
    expect(agree(timing(sung(9)), timing(sung(10.5)))).toBe(false);
    expect(agree(timing(sung(9)), timing('[00:09.00] eine Zeile\n[00:13.00] noch eine'))).toBeUndefined();
    expect(isSingable(parseLrc(sung(9)), 0)).toBe(true);
    expect(isSingable([], 100_000)).toBe(false);
  });
});

it('moves the timestamps', () => {
  const times = (ratio: number, shiftMs?: number) =>
    parseLrc(moveLrc('[00:04.00][01:00.50] line', ratio, shiftMs)).map(({ timeMs }) => timeMs);
  expect(times(1)).toEqual([4000, 60_500]);
  expect(times(0.5)).toEqual([2000, 30_250]);
  expect(times(0.5, 100)).toEqual([2100, 30_350]);
  expect(times(1, -4500)).toEqual([0, 56_000]);
});
