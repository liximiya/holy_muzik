import { describe, expect, it } from 'vitest';

import {
  bestMatches,
  blendTracks,
  coreTitle,
  isFoundByLyrics,
  isNamedLike,
  mainArtist,
  MATCH_THRESHOLD,
  matchScore,
  mergeTracks,
  normalize,
  rankByQuery,
  splitArtists,
  tidyTitle,
  versionsOf,
  withoutOwnName,
} from '@/providers/matching';
import type { SourceId, Track } from '@/providers/types';

const song = (artist: string, title: string, seconds: number, source: SourceId = 'deezer'): Track => ({
  id: `${source}:${artist}-${title}-${seconds}`,
  source,
  sourceId: `${artist}-${title}-${seconds}`,
  artist,
  title,
  durationMs: seconds * 1000,
});
const same = (a: Track, b: Track) => matchScore(a, b) >= MATCH_THRESHOLD;

describe('normalize', () => {
  it('removes accents, case and punctuation', () => {
    expect(normalize('Beyoncé — "Déjà Vu"!')).toBe('beyonce deja vu');
  });
  it('spells Cyrillic in Latin, including Kazakh letters', () => {
    expect(normalize('Кино')).toBe('kino');
    expect(normalize('Ёлка Йогурт')).toBe('elka iogurt');
    expect(normalize('Ақ пен Қара')).toBe('ak pen kara');
  });
});

describe('coreTitle', () => {
  it.each([
    ['Get Lucky (feat. Pharrell Williams & Nile Rodgers)', 'get lucky'],
    ['Numb (Official Music Video)', 'numb'],
    ['Heroes - 2017 Remaster', 'heroes'],
    ['Группа крови', 'gruppa krovi'],
    ['(I Can’t Get No) Satisfaction', 'i cant get no satisfaction'],
  ])('%s', (title, expected) => expect(coreTitle(title)).toBe(expected));
});

describe('tidyTitle', () => {
  it.each([
    ['Get Lucky (Official Audio) (feat. Pharrell Williams)', 'Get Lucky (feat. Pharrell Williams)'],
    ['Blinding Lights [Official Music Video] [4K]', 'Blinding Lights'],
    ['Комета (Премьера клипа, 2020)', 'Комета'],
    ['Плакала (официальное видео)', 'Плакала'],
    ['Lost - Lyric Video', 'Lost'],
    ['Lost | Official Visualizer', 'Lost'],
  ])('%s → %s', (title, expected) => expect(tidyTitle(title)).toBe(expected));

  it.each([
    'Stay (Live)',
    'Numb (Official Remix)',
    'Summer (2011)',
    'Video Games',
    'Clip - Clap',
    'Песня (Новая версия)',
    '(Official Video)',
  ])('leaves %s alone', (title) => expect(tidyTitle(title)).toBe(title));
});

describe('splitArtists', () => {
  it('understands every usual separator', () => {
    expect(splitArtists('Miyagi & Andy Panda')).toEqual(['miyagi', 'andy panda']);
    expect(splitArtists('Каста и Влади')).toEqual(['kasta', 'vladi']);
    expect(splitArtists('Metro Boomin, Future feat. Drake')).toEqual(['metro boomin', 'future', 'drake']);
  });
  it('does not cut words that merely contain a separator', () => {
    expect(splitArtists('Xzibit')).toEqual(['xzibit']);
    expect(splitArtists('Anderson .Paak')).toEqual(['anderson paak']);
  });
});

describe('versionsOf', () => {
  it('spots versions in English and Russian', () => {
    expect(versionsOf('Song (Slowed + Reverb)')).toEqual(['slowed']);
    expect(versionsOf('Песня (Кавер)')).toEqual(['cover']);
    expect(versionsOf('Песня (ремикс)')).toEqual(['remix']);
    expect(versionsOf('Alive')).toEqual([]);
    expect(versionsOf('Discover')).toEqual([]);
  });
});

describe('matchScore', () => {
  const original = song('Daft Punk', 'Get Lucky (feat. Pharrell Williams)', 369);
  it('accepts the same recording described differently', () => {
    expect(same(original, song('Daft Punk, Pharrell Williams & Nile Rodgers', 'Get Lucky', 370))).toBe(true);
    expect(same(song('Кино', 'Группа крови', 285), song('Kino', 'Gruppa Krovi', 286))).toBe(true);
    expect(
      same(
        song('Big Baby Tape', 'Gimme The Loot', 160),
        song('user123', 'Big Baby Tape - Gimme The Loot', 161, 'soundcloud'),
      ),
    ).toBe(true);
  });
  it('prefers the recording whose length is the closest', () => {
    const wanted = { title: 'I Got Love', artist: 'Miyagi & Эндшпиль', durationMs: 276_687 };
    const found = [275_000, 280_000, 277_000].map((durationMs) => ({ ...wanted, durationMs }));
    expect(bestMatches(wanted, found).map(({ track }) => track.durationMs)).toEqual([
      277_000, 275_000, 280_000,
    ]);
  });
  it('looks for an artist in the title only where anybody can upload', () => {
    const typed = song('a-ha', 'Take On Me', 0);
    expect(same(typed, song('한용진', 'A-ha - Take On Me', 130))).toBe(false);
    expect(
      same(
        song('a-ha', 'The Sun Always Shines on T.V.', 0),
        song('DJ', 'a-ha - The Sun Always Shines on T.V.', 300),
      ),
    ).toBe(false);
    // Of two equal ones the artist's own goes first.
    const found = [
      song('80s hits', 'a-ha - Take On Me', 225, 'youtube'),
      song('a-ha', 'Take On Me', 225, 'youtube'),
    ];
    expect(bestMatches(typed, found).map(({ track }) => track.artist)).toEqual(['a-ha', '80s hits']);
    // A guest is named in the title everywhere.
    expect(
      same(
        song('Pharrell Williams', 'Get Lucky', 0),
        song('Daft Punk', 'Get Lucky (feat. Pharrell Williams)', 369),
      ),
    ).toBe(true);
  });
  it('knows a name however a service has spelled it', () => {
    expect(same(song('Бьянка', 'Измена', 206), song('Bianka', 'Izmena', 206))).toBe(true);
    expect(same(song('Qairat Nurtas', 'Aq pen Qara', 163), song('Кайрат Нуртас', 'Ақ пен Қара', 162))).toBe(
      true,
    );
  });
  it('rejects other versions, artists and songs', () => {
    expect(same(original, song('Daft Punk', 'Get Lucky (Remix)', 369))).toBe(false);
    expect(same(original, song('Karaoke World', 'Get Lucky (Karaoke)', 369))).toBe(false);
    expect(same(original, song('Halestorm', 'Get Lucky', 369))).toBe(false);
    expect(same(original, song('Daft Punk', 'Instant Crush', 369))).toBe(false);
  });
  it('wants nearly the same name when the length is unknown', () => {
    const typed = song('Linkin Park', 'In The End', 0);
    expect(same(typed, song('Linkin Park', 'In the End', 216))).toBe(true);
    expect(same(song('The Weeknd', 'Blinding Light', 0), song('The Weeknd', 'Blinding Lights', 200))).toBe(
      true,
    );
    expect(same(typed, song('Jay-Z & Linkin Park', 'Izzo / In the End', 165))).toBe(false);
    expect(same(typed, song('Linkin Park', 'Waiting for the End', 232))).toBe(false);
  });
  it('does not mind a note about where the song comes from', () => {
    const film = song('Post Malone, Swae Lee', 'Sunflower (Spider-Man: Into the Spider-Verse)', 158);
    expect(same(song('Post Malone', 'Sunflower', 0), film)).toBe(true);
    expect(same(film, song('Post Malone', 'Sunflower', 158))).toBe(true);
    expect(same(song('Post Malone', 'Sunflower', 0), song('Post Malone', 'Sunflower (Remix)', 160))).toBe(
      false,
    );
  });
  it('rejects the right name with a wrong length', () => {
    expect(same(original, song('Daft Punk', 'Get Lucky', 248))).toBe(false);
  });
  it('puts the closest duration first', () => {
    const found = [song('Daft Punk', 'Get Lucky', 374), song('Daft Punk', 'Get Lucky', 369)];
    expect(bestMatches(original, found)[0]?.track.durationMs).toBe(369_000);
  });
});

describe('mergeTracks', () => {
  it('joins one song from several services and keeps the order', () => {
    const first = mergeTracks(
      [],
      [song('Adele', 'Hello', 295, 'youtube'), song('Lionel Richie', 'Hello', 250, 'youtube')],
    );
    const merged = mergeTracks(first, [
      { ...song('Adele', 'Hello', 296, 'deezer'), album: '25' },
      song('Adele', 'Skyfall', 286, 'deezer'),
    ]);
    expect(merged.map((track) => `${track.artist} ${track.title}`)).toEqual([
      'Adele Hello',
      'Lionel Richie Hello',
      'Adele Skyfall',
    ]);
    expect(merged[0]).toMatchObject({ source: 'youtube', album: '25', foundOn: ['youtube', 'deezer'] });
  });
  it('joins a song and the sound of its clip, but only of the same artist', () => {
    const clip = { ...song('Тима Белорусских', 'Мокрые кроссы', 229, 'youtube'), plays: 52 };
    const merged = mergeTracks([{ ...song('Тима Белорусских', 'Мокрые кроссы', 212), foundOn: [] }], [clip]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ durationMs: 212_000, plays: 52 });
    expect(mergeTracks([], [song('KSYNY', 'Мокрые кроссы', 229), clip])).toHaveLength(2);
  });
  it('joins songs whose names are spelled differently', () => {
    const rows = [
      song('Бьянка', 'Измена', 206),
      song('Bianka', 'Измена', 206),
      song('Bianka', 'Izmena', 207),
    ];
    expect(mergeTracks([], rows)).toHaveLength(1);
    expect(
      mergeTracks([], [song('Кайрат', 'Ақ пен Қара', 163), song('Qairat', 'Aq pen Qara', 163)]),
    ).toHaveLength(1);
  });
  it('keeps edits of a different length apart', () => {
    expect(
      mergeTracks([], [song('Daft Punk', 'Get Lucky', 248), song('Daft Punk', 'Get Lucky', 369)]),
    ).toHaveLength(2);
  });
});

describe('uploads called "Artist - Title"', () => {
  const upload = (uploader: string, title: string, seconds: number): Track => ({
    ...song(uploader, title, seconds),
    id: `soundcloud:${title}`,
    source: 'soundcloud',
  });

  it('lose the name of the artist whose page it is', () => {
    expect(withoutOwnName('Pick A Piper - Sentience (feat Sophia)', 'Pick a Piper')).toEqual({
      title: 'Sentience (feat Sophia)',
      artist: 'Pick a Piper',
    });
    expect(withoutOwnName('MiyaGi & Эндшпиль – I Got Love', 'Miyagi')).toEqual({
      title: 'I Got Love',
      artist: 'MiyaGi & Эндшпиль',
    });
  });

  it('keep the name of anybody else, and other dashes', () => {
    for (const [title, artist] of [
      ['Fat Freddys Drop - Del Fuego (Carl Borg Remix)', 'Carl Borg'],
      ['All Night Long at Tunnelvision - Part 1', 'Mount Kimbie'],
      ['Waiting For Love - Avicii', 'AzKryptoN'],
      ['Self-titled', 'Self'],
    ] as const) {
      expect(withoutOwnName(title, artist)).toEqual({ title, artist });
    }
  });

  it('are the same song as the official one', () => {
    const official = song('Imagine Dragons', 'Demons', 177);
    const label = upload('Interscope Records', 'Imagine Dragons - Demons', 178);
    expect(mergeTracks([], [official, label])).toHaveLength(1);
    expect(mergeTracks([], [label, official])).toHaveLength(1);
  });

  it('are different songs if they are remixes, longer or by others', () => {
    const official = song('Dua Lipa', 'Levitating', 203);
    const others = [
      upload('Loveblonde', 'Dua Lipa - Levitating (Fixed Remix)', 203),
      upload('Loveblonde', 'Dua Lipa - Levitating', 290),
      upload('Loveblonde', 'Somebody - Levitating', 203),
      upload('Dua Lipa', 'Levitating - Dua', 203),
    ];
    expect(mergeTracks([], [official, ...others])).toHaveLength(5);
  });
});

describe('rankByQuery', () => {
  const found = (query: string, ...names: string[]) =>
    rankByQuery(
      query,
      names.map((name) => ({ artist: name.split(' - ')[0] ?? '', title: name.split(' - ')[1] ?? '' })),
    ).map(({ artist, title }) => `${artist} - ${title}`);

  it('puts what fits above what does not and keeps the rest of the order', () => {
    expect(found('gorillaz', 'Van Snyder - Gorilla Zippo', 'Gorillaz - 19-2000', 'Gorillaz - DARE')).toEqual([
      'Gorillaz - 19-2000',
      'Gorillaz - DARE',
      'Van Snyder - Gorilla Zippo',
    ]);
  });
  it('knows that names are spelled differently', () => {
    expect(found('макан', 'Манана - Герои не умирают', 'MACAN - ASPHALT 8')[0]).toBe('MACAN - ASPHALT 8');
    expect(found('виктор цой', 'Виктор - Песня', 'Viktor Tsoi - Zvezda')[0]).toBe('Viktor Tsoi - Zvezda');
    expect(found('скриптонит', 'Скрип - Тонит', 'Skryptonite - Положение')[0]).toBe(
      'Skryptonite - Положение',
    );
  });
  it('understands an unfinished word', () => {
    expect(found('blinding lig', 'Blind - Light', 'The Weeknd - Blinding Lights')[0]).toBe(
      'The Weeknd - Blinding Lights',
    );
  });
  it('asks about fame only among what fits', () => {
    const songs = [
      { artist: 'Sting', title: 'Shape Of My Heart', plays: 900 },
      { artist: 'Somebody', title: 'Hello', plays: 5 },
      { artist: 'Adele', title: 'Hello', plays: 500 },
    ];
    const ranked = rankByQuery('hello', songs, ({ plays }) => plays);
    expect(ranked.map(({ artist }) => artist)).toEqual(['Adele', 'Somebody', 'Sting']);
  });
});

describe('isFoundByLyrics', () => {
  it('tells a line of a song from a name', () => {
    const queen = { artist: 'Queen', title: 'Bohemian Rhapsody' };
    expect(isFoundByLyrics('is this the real life', queen)).toBe(true);
    expect(isFoundByLyrics('queen bohemian rhapsody video', queen)).toBe(false);
    expect(isFoundByLyrics('queen bohemian rhapsody live', queen)).toBe(false);
    expect(isFoundByLyrics('real life', queen)).toBe(false);
    expect(isFoundByLyrics('is this the real life', undefined)).toBe(false);
  });
});

describe('mainArtist', () => {
  it('takes the first of several and keeps whole names whole', () => {
    expect(mainArtist('Kai Angel, 9mice')).toBe('Kai Angel');
    expect(mainArtist('MACAN feat. A.V.G')).toBe('MACAN');
    expect(mainArtist('Король и Шут')).toBe('Король и Шут');
    expect(mainArtist('Miyagi & Эндшпиль, Рем Дигга')).toBe('Miyagi & Эндшпиль');
    expect(mainArtist('Tyler, The Creator, Kali Uchis')).toBe('Tyler, The Creator');
    expect(mainArtist('Lil Nas X')).toBe('Lil Nas X');
  });
});

describe('blendTracks', () => {
  it('puts first what several services agree on', () => {
    const cover = song('Hawk Nelson', 'Hello', 181, 'youtube');
    const blended = blendTracks([
      { weight: 1, tracks: [cover, song('Adele', 'Hello', 295, 'youtube')] },
      { weight: 1, tracks: [song('Adele', 'Hello', 295, 'yandex'), song('OMFG', 'Hello', 226, 'yandex')] },
    ]);
    expect(blended.map(({ artist }) => artist)).toEqual(['Adele', 'Hawk Nelson', 'OMFG']);
    expect(blended[0]?.foundOn).toEqual(['youtube', 'yandex']);
  });
  it('listens to one service once, however many copies of a song it has', () => {
    const copies = [1, 2, 3].map(() => song('NoName', 'Hello', 200, 'soundcloud'));
    const blended = blendTracks([
      { weight: 0.3, tracks: copies },
      { weight: 1, tracks: [song('Adele', 'Hello', 295, 'yandex')] },
    ]);
    expect(blended.map(({ artist }) => artist)).toEqual(['Adele', 'NoName']);
  });
});

it('recognises an artist by name', () => {
  expect(isNamedLike('макан', 'MACAN')).toBe(true);
  expect(isNamedLike('Skriptonit', 'Скриптонит')).toBe(true);
  expect(isNamedLike('мака', 'MACAN')).toBe(false);
  expect(isNamedLike('макан', undefined)).toBe(false);
});
