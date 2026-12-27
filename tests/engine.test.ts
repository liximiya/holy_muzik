import { describe, expect, it } from 'vitest';

import type { OwnSong } from '@/db/taste';
import { luckOf } from '@/lib/random';
import { artistKey, songName } from '@/providers/matching';
import type { Track } from '@/providers/types';
import { dateKey, dayStart, weekStart } from '@/services/taste/calendar';
import { composeDay, composeWeek, DAY_SONGS, restOf, WEEK_SONGS } from '@/services/taste/compose';
import {
  apart,
  circlesOf,
  isRealSong,
  neighbourhoods,
  shares,
  songsNear,
  strangersNear,
  weave,
  type Found,
  type Kin,
  type Known,
  type Loved,
} from '@/services/taste/engine';

const kin = (name: string): Kin => ({
  key: artistKey(name),
  name,
  genres: [],
  source: 'yandex',
  sourceId: name,
});
const loved = (name: string, weight = 1): Loved => ({ key: artistKey(name), name, weight });

function song(artist: string, title: string, more: Partial<Track> = {}): Track {
  const sourceId = `${artist}/${title}`;
  return {
    id: `yandex:${sourceId}`,
    source: 'yandex',
    sourceId,
    title,
    artist,
    durationMs: 180_000,
    ...more,
  };
}

/** Everybody of one kind of music is like everybody else there. */
function world(...kinds: string[][]): Map<string, Kin[]> {
  return new Map(
    kinds.flatMap((names) =>
      names.map((name) => [artistKey(name), names.filter((other) => other !== name).map(kin)] as const),
    ),
  );
}

const rock = ['Kino', 'Alisa', 'Akvarium', 'Nautilus', 'Picnic'];
const rap = ['Macan', 'Scriptonite', 'Pharaoh', 'Markul', 'Basta'];

describe('kinds of music', () => {
  it('sorts artists by whom they are like, the greater love first', () => {
    const all = [
      ...rock.slice(0, 2).map((name) => loved(name)),
      ...rap.slice(0, 3).map((name) => loved(name)),
    ];
    const circles = circlesOf(all, world(rock, rap));
    expect(circles.map(({ artists }) => artists.map(({ name }) => name).sort())).toEqual([
      ['Macan', 'Pharaoh', 'Scriptonite'],
      ['Alisa', 'Kino'],
    ]);
  });

  it('somebody met by chance does not get a circle of their own', () => {
    const all = [
      ...rock.map((name) => loved(name, 3)),
      ...rap.map((name) => loved(name, 3)),
      loved('Mozart', 0.5),
    ];
    const circles = circlesOf(all, world(rock, rap));
    expect(circles).toHaveLength(2);
    expect(circles.flatMap(({ artists }) => artists).map(({ name }) => name)).not.toContain('Mozart');
  });

  it('whoever listens to one kind of music gets it in parts', () => {
    const left = Array.from({ length: 5 }, (_, i) => `Left ${i}`);
    const right = Array.from({ length: 5 }, (_, i) => `Right ${i}`);
    const kinOf = new Map(
      [left, right].flatMap((side) =>
        side.map((name) => {
          const near = side.filter((other) => other !== name);
          return [artistKey(name), [...near, ...left, ...right].map(kin)] as const;
        }),
      ),
    );
    const circles = circlesOf(
      [...left, ...right].map((name) => loved(name)),
      kinOf,
    );
    expect(circles.length).toBeGreaterThan(1);
    expect(circles.flatMap(({ artists }) => artists)).toHaveLength(10);
  });

  it('nobody asked, nothing answered: no circles', () => {
    expect(circlesOf([], new Map())).toEqual([]);
    expect(circlesOf([loved('One')], new Map())).toHaveLength(1);
  });
});

describe('artists the user does not know', () => {
  const kinOf = world(rock, rap);
  const circles = circlesOf([loved('Kino', 3), loved('Alisa', 3), loved('Macan', 1)], kinOf);

  it('whoever is near several favourites comes first, and knows their circle', () => {
    const found = strangersNear(circles, kinOf, (key) => key === artistKey('Picnic'));
    expect(found[0]).toMatchObject({ score: 1, circle: 0 });
    expect(['Akvarium', 'Nautilus']).toContain(found[0]?.kin.name);
    expect(found.map((one) => one.kin.name)).not.toContain('Picnic');
    expect(found.find((one) => one.kin.name === 'Basta')).toMatchObject({ circle: 1 });
    expect(found[0]?.like.map(({ name }) => name).sort()).toEqual(['Alisa', 'Kino']);
  });

  it('everybody near has a place, the favourites their own one', () => {
    const places = neighbourhoods(circles, kinOf);
    expect(places.get(artistKey('Picnic'))).toBe(0);
    expect(places.get(artistKey('Macan'))).toBe(1);
    expect(places.get('nobody')).toBeUndefined();
  });
});

describe('songs worth offering', () => {
  const nobody: Known = { hasSong: () => false, hasArtist: () => false, welcome: () => 1 };

  it('knows a song from what has been made of it', () => {
    expect(isRealSong(song('A', 'Night'))).toBe(true);
    for (const title of [
      'Night (Slowed)',
      'Night x Day',
      'Somebody - Night',
      'Night #shorts',
      'N'.repeat(70),
    ]) {
      expect(isRealSong(song('A', title))).toBe(false);
    }
    expect(isRealSong(song('A', 'Night', { durationMs: 20_000 }))).toBe(false);
    expect(isRealSong(song('A', 'Night', { durationMs: 3_600_000 }))).toBe(false);
    expect(isRealSong(song('A', 'Night', { durationMs: 0 }))).toBe(true);
  });

  it('what several songs lead to wins, what is known or refused is left out', () => {
    const nearby = [
      { weight: 1, circle: 0, tracks: [song('A', 'One'), song('B', 'Both'), song('C', 'Heard')] },
      {
        weight: 1,
        circle: 1,
        tracks: [song('D', 'Two'), song('B', 'Both (Official Video)'), song('E', 'No')],
      },
      { weight: 1, circle: 1, tracks: [song('F', 'Three'), song('B', 'Both')] },
    ];
    const known: Known = {
      hasSong: (artist, name) => artist === artistKey('C') && name === songName('Heard'),
      hasArtist: (artist) => artist === artistKey('A'),
      welcome: (track) => (track.artist === 'E' ? 0 : 1),
    };
    const found = songsNear(nearby, [], [], known);
    expect(found[0]).toMatchObject({ artist: 'b', circle: 1, isNewArtist: true });
    expect(found.map(({ track }) => track.artist).sort()).toEqual(['A', 'B', 'D', 'F']);
    expect(found.find(({ artist }) => artist === 'a')?.isNewArtist).toBe(false);
  });

  it('a hit of a close artist counts, a song they only sing along in does not', () => {
    const of = { kin: kin('Close'), score: 1, circle: 2, like: [] };
    const hits = [
      { of, tracks: [song('Close', 'Hit'), song('Star, Close', 'Together'), song('Close', 'Next')] },
    ];
    const found = songsNear([], hits, [of], nobody);
    expect(found.map(({ name }) => name)).toEqual(['hit', 'next']);
    expect(found[0]).toMatchObject({ circle: 2, isNewArtist: true });
  });

  it('somebody nobody has put near the favourites stays behind', () => {
    const of = { kin: kin('Close'), score: 0.5, circle: 0, like: [] };
    const nearby = [{ weight: 1, circle: 0, tracks: [song('Chance', 'First'), song('Close', 'Second')] }];
    expect(songsNear(nearby, [], [of], nobody).map(({ track }) => track.artist)).toEqual(['Close', 'Chance']);
  });
});

describe('order', () => {
  it('shares places in proportion, and a small love keeps one', () => {
    const places = shares([{ weight: 20 }, { weight: 6 }, { weight: 1 }], 30);
    expect(places.reduce((sum, count) => sum + count)).toBe(30);
    expect(places[0]).toBeGreaterThan(places[1]!);
    expect(places[2]).toBeGreaterThanOrEqual(1);
    expect(shares([], 30)).toEqual([]);
  });

  it('spreads lists evenly and keeps the same artist apart', () => {
    expect(
      weave([
        ['a', 'a', 'a', 'a'],
        ['b', 'b'],
      ]).join(''),
    ).toBe('abaaba');
    expect(apart([...'aaabbc'], (item) => item, 1).join('')).toBe('ababac');
    expect(apart(['a', 'a'], (item) => item)).toEqual(['a', 'a']);
  });
});

function found(artist: string, circle: number, score: number, isNewArtist = true): Found {
  return { track: song(artist, `Song of ${artist}`), artist, name: artist, circle, score, isNewArtist };
}

describe('the discovery of the week', () => {
  const circles = [
    { artists: [], weight: 10 },
    { artists: [], weight: 4 },
  ];
  const many = (name: string, circle: number, count: number, isNew = true) =>
    Array.from({ length: count }, (_, i) => found(`${name}${i}`, circle, 1 - i / 100, isNew));

  it('each kind of music gets its part, each artist one song, and a few of them are known', () => {
    const all = [...many('a', 0, 40), ...many('b', 1, 40), ...many('k', 0, 20, false), found('a0', 0, 0.99)];
    const week = composeWeek(all, circles);
    expect(week).toHaveLength(WEEK_SONGS);
    expect(new Set(week.map(({ artist }) => artist)).size).toBe(WEEK_SONGS);
    const count = (test: (one: Found) => boolean) => week.filter(test).length;
    expect(count(({ circle }) => circle === 0)).toBe(shares(circles, WEEK_SONGS)[0]);
    expect(count(({ isNewArtist }) => !isNewArtist)).toBeGreaterThan(2);
    expect(count(({ isNewArtist }) => !isNewArtist)).toBeLessThan(8);
    expect(week[0]?.artist).toBe('a0');
  });

  it('what is missing in one kind of music is taken from another one', () => {
    const week = composeWeek([...many('a', 0, 60), ...many('b', 1, 2)], circles);
    expect(week).toHaveLength(WEEK_SONGS);
    expect(composeWeek(many('a', 0, 5), circles)).toHaveLength(5);
  });
});

describe('the mix of the day', () => {
  const NOW = 1_800_000_000_000;
  const own = (artist: string, title: string, last: number | null = null): OwnSong => ({
    track: song(artist, title),
    care: 3,
    last,
  });
  const library = Array.from({ length: 80 }, (_, i) => own(`Loved ${i % 16}`, `Song ${i}`));
  const fresh = Array.from({ length: 80 }, (_, i) => found(`New ${i}`, 0, 1 / (i + 1)));

  it('begins with a familiar song, more than half of it is familiar, and nobody comes twice in a row', () => {
    const mix = composeDay(library, fresh, luckOf('today'), NOW);
    expect(mix).toHaveLength(DAY_SONGS);
    expect(mix[0]?.artist).toMatch(/^Loved/);
    const familiar = mix.filter(({ artist }) => artist.startsWith('Loved')).length;
    expect(familiar).toBeGreaterThan(DAY_SONGS / 2);
    mix.forEach(({ artist }, place) => {
      expect(mix.slice(place + 1, place + 3).map((next) => next.artist)).not.toContain(artist);
    });
  });

  it('is the same during a day and another one tomorrow', () => {
    const ids = (day: string) => composeDay(library, fresh, luckOf(day), NOW).map(({ id }) => id);
    expect(ids('today')).toEqual(ids('today'));
    expect(ids('today')).not.toEqual(ids('tomorrow'));
  });

  it('what was heard yesterday has a rest', () => {
    const heard = library.map((one, i) => (i < 40 ? { ...one, last: NOW - 3_600_000 } : one));
    const mix = composeDay(heard, [], luckOf('today'), NOW);
    const tired = mix.filter(({ title }) => Number(title.slice(5)) < 40).length;
    expect(tired).toBeLessThan(mix.length / 4);
    expect(restOf(null, NOW)).toBe(1);
  });

  it('a few own songs get company, but too little is no mix', () => {
    const mix = composeDay(library.slice(0, 4), fresh, luckOf('today'), NOW);
    expect(mix).toHaveLength(22);
    expect(composeDay(library.slice(0, 4), fresh.slice(0, 3), luckOf('today'), NOW)).toEqual([]);
  });
});

describe('the calendar', () => {
  const at = (...parts: [number, number, number, number?]) => new Date(...parts).getTime();

  it('a day begins in the morning, a week on Monday', () => {
    expect(dateKey(dayStart(at(2026, 11, 26, 3)))).toBe('2026-12-25');
    expect(dateKey(dayStart(at(2026, 11, 26, 5)))).toBe('2026-12-26');
    for (const day of [21, 24, 27]) expect(dateKey(weekStart(at(2026, 11, day, 12)))).toBe('2026-12-21');
    expect(dateKey(weekStart(at(2026, 11, 28, 2)))).toBe('2026-12-21');
    expect(dateKey(weekStart(at(2026, 11, 28, 5)))).toBe('2026-12-28');
  });
});
