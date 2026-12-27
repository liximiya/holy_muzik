import { describe, expect, it, vi } from 'vitest';

import { artistKey, isSameSong, namesInside, songName, type Answer } from '@/providers/matching';
import type { SourceId, Track } from '@/providers/types';

vi.mock('@/db/library', () => ({ tasteOf: vi.fn() }));
vi.mock('@/db/taste', () => ({ allOpinions: vi.fn(), careByArtist: vi.fn() }));
vi.mock('@/store/settings', () => ({ isSourceEnabled: () => true }));

const { mixRadio } = await import('@/services/player/similar');
const { isRefusedBy } = await import('@/services/taste/portrait');

let number = 0;
const song = (artist: string, title: string, source: SourceId = 'youtube', seconds = 200): Track => ({
  id: `${source}:${++number}`,
  source,
  sourceId: String(number),
  title,
  artist,
  durationMs: seconds * 1000,
});
const answer = (tracks: Track[], weight = 1): Answer => ({ tracks, weight });
const NOTHING = new Set<string>();
const NO_TASTE = { artists: NOTHING, unwanted: NOTHING, heard: NOTHING, skipped: NOTHING };
const mix = (seed: Track, answers: Answer[], avoid: Track[] = [], taste = NO_TASTE) =>
  mixRadio([seed], answers, avoid, taste, { random: () => 0.5 }).map(
    ({ artist, title }) => `${artist} - ${title}`,
  );

describe('songName', () => {
  it.each([
    ['Numb (Live in Texas)', 'numb'],
    ['Numb - slowed + reverb', 'numb'],
    ['Без названия 2 (slowed)', 'bez nazvaniya 2'],
    ['Starboy (feat. Daft Punk) [Official Video]', 'starboy'],
    ['Remix', 'remix'],
  ])('%s', (title, name) => expect(songName(title)).toBe(name));
});

describe('isSameSong', () => {
  const same = (a: string, b: string) => isSameSong(songName(a), songName(b));
  it('sees one song in its versions', () => {
    expect(same('Не виновен', 'не виновен x snd')).toBe(true);
    expect(same('Icegergert - Не виновен', 'Не виновен (speed up)')).toBe(true);
    expect(same('Кино', 'Кинолента')).toBe(false);
    expect(same('Hello', 'Hello Juliet')).toBe(false);
  });
});

it('finds the songs a mash-up was made of', () => {
  expect(namesInside('Djnik- Не виновен x Snd x Nanana')).toEqual(['Djnik', 'Не виновен', 'Nanana']);
  expect(namesInside('Без названия 2 (slowed)')).toEqual(['Без названия 2']);
});

describe('mixRadio', () => {
  const seed = song('ICEGERGERT', 'Не виновен');

  it('never plays the same song again, whatever it is called', () => {
    const queue = mix(
      seed,
      [
        answer([
          song('хардкор', 'не виновен x snd'),
          song('ICEGERGERT', 'Не виновен (slowed)'),
          song('Полка', 'Запах духов'),
          song('DJ', 'Полка - Запах духов'),
          song('MACAN', 'Май'),
        ]),
      ],
      [song('MACAN', 'Май')],
    );
    expect(queue).toEqual(['Полка - Запах духов']);
  });

  it('trusts artists named by two services', () => {
    const queue = mix(seed, [
      answer([song('Nobody', 'One'), song('Yasmi', 'Two')]),
      answer([song('YASMI', 'Three', 'yandex')]),
    ]);
    expect(queue).toEqual(['YASMI - Three', 'Nobody - One', 'Yasmi - Two']);
  });

  it('gives an artist a rest, and no more than three songs', () => {
    const same = Array.from({ length: 6 }, (_, i) => song('Same', `Song number ${'abcdef'[i]}`));
    const others = Array.from({ length: 9 }, (_, i) => song(`Artist${i}`, `Other ${'abcdefghi'[i]}`));
    const queue = mix(seed, [answer([...same, ...others])]).map((line) => line.split(' - ')[0]);
    const places = queue.flatMap((artist, place) => (artist === 'Same' ? place : []));
    expect(places).toHaveLength(3);
    expect(Math.min(...places.slice(1).map((place, i) => place - places[i]!))).toBeGreaterThan(3);
  });

  it('leaves out remixes and long mixes, unless a remix was chosen', () => {
    const found = [song('A', 'Alpha (Remix)'), song('B', 'Beta', 'youtube', 3600), song('C', 'Gamma')];
    expect(mix(seed, [answer(found)])).toEqual(['C - Gamma']);
    expect(mix(song('X', 'Omega (Remix)'), [answer(found)])).toContain('A - Alpha (Remix)');
  });

  it('knows the taste of the user', () => {
    const heard = song('B', 'Beta');
    const queue = mix(seed, [answer([heard, song('C', 'Gamma'), song('Yasmi', 'Delta')])], [], {
      ...NO_TASTE,
      artists: new Set(['iasmi']),
      heard: new Set([heard.id]),
    });
    expect(queue).toEqual(['Yasmi - Delta', 'C - Gamma', 'B - Beta']);
  });

  it('does not come back with what was switched off', () => {
    const skipped = song('B', 'Beta');
    const queue = mix(seed, [answer([skipped, song('Boring', 'Omega'), song('C', 'Gamma')])], [], {
      ...NO_TASTE,
      unwanted: new Set([artistKey('Boring')]),
      skipped: new Set([skipped.id]),
    });
    expect(queue).toEqual(['C - Gamma', 'Boring - Omega']);
  });

  it('never offers what the user has refused', () => {
    const found = [song('B', 'Beta'), song('C & Boring', 'Gamma'), song('D', 'Delta')];
    const isRefused = isRefusedBy(new Set(['song:b|beta', 'artist:boring']));
    const queue = mixRadio([seed], [answer(found)], [], NO_TASTE, { random: () => 0.5, isRefused });
    expect(queue.map(({ title }) => title)).toEqual(['Delta']);
  });

  it('knows a refused band by its whole name', () => {
    const isRefused = isRefusedBy(new Set([`artist:${artistKey('Король и Шут')}`]));
    expect(isRefused({ artist: 'Король и Шут', title: 'Лесник' })).toBe(true);
    expect(isRefused({ artist: 'Баста, Король и Шут', title: 'Вместе' })).toBe(true);
    expect(isRefused({ artist: 'Баста', title: 'Вместе (feat. Король и Шут)' })).toBe(true);
    expect(isRefused({ artist: 'Шут', title: 'Лесник' })).toBe(false);
  });
});
