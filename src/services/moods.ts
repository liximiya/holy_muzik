import { queryOptions } from '@tanstack/react-query';

import { tasteOf } from '@/db/library';
import { queryClient } from '@/lib/queryClient';
import { draw, inTurn, luckOf, shuffled } from '@/lib/random';
import { yandex } from '@/providers/registry';
import type { CollectionSummary, Track } from '@/providers/types';
import { readJson, writeJson } from '@/store/storage';

import { fetchCollection } from './collections';
import { mixRadio } from './player/similar';
import { dateKey, dayStart } from './taste/calendar';
import { isRefusedBy, refusals } from './taste/portrait';

/** What each mood, genre and decade is called by the service, and the light it is seen in. */
export const MOODS = {
  sad: { tag: 'Грустная музыка', light: '#6FA8FF' },
  happy: { tag: 'Радостная музыка', light: '#FFD25E' },
  dreamy: { tag: 'Мечтательное', light: '#B79BFF' },
  love: { tag: 'Для влюблённых', light: '#FF7A9E' },
  calm: { tag: 'Расслабленная музыка', light: '#7FE0C2' },
  dark: { tag: 'Мрачное', light: '#9A8CC8' },
  angry: { tag: 'Агрессивное', light: '#FF5A4A' },
  epic: { tag: 'Эпичная музыка', light: '#FFB36B' },
  warm: { tag: 'Душевное', light: '#FFC58C' },
  spring: { tag: 'Весенняя музыка', light: '#A6E887' },
  summer: { tag: 'Летняя музыка', light: '#FFE066' },
  autumn: { tag: 'Осенняя музыка', light: '#FF9A4D' },
  winter: { tag: 'Зимняя музыка', light: '#A9D8FF' },
  newYear: { tag: 'Новогодняя музыка', light: '#FF6B5E' },

  drive: { tag: 'За рулём', light: '#FF8A4C' },
  workout: { tag: 'Музыка для тренировки', light: '#FF5D5D' },
  running: { tag: 'Бег', light: '#7CF08A' },
  party: { tag: 'Музыка для вечеринки', light: '#FF6BE0' },
  study: { tag: 'Учёба', light: '#8FD3FF' },
  sleep: { tag: 'Музыка, чтобы заснуть', light: '#8E9BFF' },
  waking: { tag: 'Музыка, чтобы проснуться', light: '#FFDF7A' },
  date: { tag: 'Музыка для свидания', light: '#FF8FB1' },
  travel: { tag: 'Музыка для путешествия', light: '#6FE3FF' },

  rap: { tag: 'Рэп и хип-хоп', light: '#59CD9C' },
  pop: { tag: 'Поп', light: '#FF7D7C' },
  rock: { tag: 'Рок-музыка', light: '#FF6A3D' },
  electronic: { tag: 'Электроника', light: '#7C8CFF' },
  phonk: { tag: 'Фонк', light: '#A97BFF' },
  dance: { tag: 'Танцевальная музыка', light: '#F2CB2E' },
  rnb: { tag: 'R&B', light: '#C3E46A' },
  indie: { tag: 'Инди', light: '#7FB6F0' },
  alternative: { tag: 'Альтернатива', light: '#E8718B' },
  metal: { tag: 'Метал', light: '#C4C9D4' },
  punk: { tag: 'Панк', light: '#F0508F' },
  chanson: { tag: 'Шансон', light: '#E8705F' },
  kpop: { tag: 'K-Pop', light: '#FF9BD2' },
  jazz: { tag: 'Джаз', light: '#E8A44A' },
  classical: { tag: 'Классическая музыка', light: '#E6DCC3' },
  soundtracks: { tag: 'Саундтреки', light: '#8AD6D0' },

  evergreen: { tag: 'Вечные хиты', light: '#FFD88A' },
  y2020: { tag: 'Музыка 2020-х', light: '#FF6F9C' },
  y2010: { tag: 'Музыка 2010-х', light: '#FF9466' },
  y2000: { tag: 'Музыка 2000-х', light: '#F2C14E' },
  y1990: { tag: 'Музыка 90-х', light: '#8FE36B' },
  y1980: { tag: 'Музыка 80-х', light: '#E05CFF' },
  y1970: { tag: 'Музыка 70-х', light: '#FFA94D' },
  y1960: { tag: 'Музыка 60-х', light: '#D8C3A5' },
} as const satisfies Record<string, { tag: string; light: string }>;

export type MoodId = keyof typeof MOODS;

/** The mood of the time of the year: the holidays from the middle of December on. */
export function seasonOf(date: Date): MoodId {
  const month = date.getMonth();
  if ((month === 11 && date.getDate() >= 15) || (month === 0 && date.getDate() <= 8)) return 'newYear';
  return (['winter', 'spring', 'summer', 'autumn'] as const)[Math.floor(((month + 1) % 12) / 3)] ?? 'winter';
}

/** The genres the user listens to come before the others. */
export function moodGroups(
  favourites: readonly MoodId[] = [],
  now = new Date(),
): readonly { id: 'mood' | 'doing' | 'genre' | 'time'; moods: MoodId[] }[] {
  const genres: MoodId[] = [
    'rap',
    'pop',
    'rock',
    'phonk',
    'electronic',
    'rnb',
    'indie',
    'dance',
    'alternative',
    'metal',
    'punk',
    'kpop',
    'chanson',
    'jazz',
    'classical',
    'soundtracks',
  ];
  return [
    {
      id: 'mood',
      moods: [seasonOf(now), 'sad', 'happy', 'dreamy', 'love', 'calm', 'dark', 'angry', 'epic', 'warm'],
    },
    {
      id: 'doing',
      moods: ['drive', 'workout', 'party', 'study', 'sleep', 'waking', 'running', 'date', 'travel'],
    },
    {
      id: 'genre',
      moods: [
        ...favourites.filter((genre) => genres.includes(genre)),
        ...genres.filter((genre) => !favourites.includes(genre)),
      ],
    },
    {
      id: 'time',
      moods: ['evergreen', 'y2020', 'y2010', 'y2000', 'y1990', 'y1980', 'y1970', 'y1960'],
    },
  ];
}

export function moodQuery(id: MoodId) {
  return queryOptions({
    queryKey: ['mood', id],
    queryFn: ({ signal }) => yandex.getTagPlaylists(MOODS[id].tag, signal),
    staleTime: 6 * 60 * 60_000,
  });
}

/** Out of so many of the best playlists of a genre… */
const POPULAR = 24;
/** …so many come to the home page for a day. */
const A_DAY = 6;
const SHELF = 'showcase.own';

export interface GenrePlaylist extends CollectionSummary {
  genre: MoodId;
}

interface Shelf {
  day: string;
  genres: readonly MoodId[];
  items: GenrePlaylist[];
}

/** Playlists of these genres: other ones every day, one genre after another. */
export async function playlistsOfDay(genres: readonly MoodId[], now = Date.now()): Promise<GenrePlaylist[]> {
  const day = dateKey(dayStart(now));
  const saved = readJson<Shelf>(SHELF);
  if (saved?.day === day && saved.genres.join() === genres.join()) return saved.items;
  const random = luckOf(`playlists ${day}`);
  const lists: GenrePlaylist[][] = [];
  try {
    // One question at a time: the service does not like several at once.
    for (const genre of genres) {
      const found = await queryClient.fetchQuery(moodQuery(genre));
      const items = found.filter(({ artworkUrl }) => artworkUrl).slice(0, POPULAR);
      lists.push(draw(items, A_DAY, () => 1, random).map((item) => ({ ...item, genre })));
    }
  } catch (error) {
    // Without a connection yesterday's ones are better than nothing.
    if (saved && saved.items.length > 0) return saved.items;
    throw error;
  }
  const byId = new Map(inTurn(...lists).map((item) => [item.sourceId, item]));
  const items = [...byId.values()];
  if (items.length > 0) writeJson(SHELF, { day, genres, items } satisfies Shelf);
  return items;
}

/** Out of so many of the best playlists of a mood… */
const BEST = 8;
/** …so many are mixed at a time. */
const MIXED = 3;

/** Songs of a mood: other ones every time, and closer to the taste of the user. */
export async function moodTracks(id: MoodId): Promise<Track[]> {
  const playlists = await queryClient.fetchQuery(moodQuery(id));
  const chosen = shuffled(playlists.slice(0, BEST)).slice(0, MIXED);
  const results = await Promise.allSettled(chosen.map(fetchCollection));
  const lists = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value.tracks] : []));
  const failure = results.find((result) => result.status === 'rejected');
  if (lists.length === 0 && failure) throw failure.reason;
  const answers = lists.map((tracks) => ({ tracks: shuffled(tracks).slice(0, 60), weight: 1 }));
  const [taste, never] = await Promise.all([tasteOf(), refusals()]);
  return mixRadio([], answers, [], taste, { isAnyVersion: true, isRefused: isRefusedBy(never) });
}
