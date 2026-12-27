import { create } from 'zustand';

import type { MoodId } from '@/services/moods';
import { readJson, writeJson } from '@/store/storage';

import type { KinOf, Loved } from './engine';

/** The genres of the app and all that belongs to them in the words of the service. */
const WORDS = {
  rap: 'rap rusrap foreignrap kazakhrap turkishrap',
  pop: 'pop ruspop estrada rusestrada uzbekpop uzretropop kazestrada latinfolk reggaeton',
  rock: 'rock rusrock hardrock allrock ukrrock folkrock prog rnr stonerrock newwave',
  phonk: 'phonkgenre',
  electronic:
    'electronics dnb trance techno dubstep breakbeatgenre idmgenre bassgenre triphopgenre ambientgenre hyperpopgenre industrial experimental',
  rnb: 'rnb soul funk',
  indie: 'indie local-indie',
  dance: 'dance house edmgenre disco',
  alternative: 'alternative postpunk',
  metal:
    'metal metalcoregenre alternativemetal numetal classicmetal thrashmetal posthardcore progmetal epicmetal deathmetal',
  punk: 'punk hardcore ska',
  kpop: 'kpop',
  chanson: 'shanson',
  jazz: 'jazz blues',
  classical: 'classical modern',
  soundtracks: 'soundtrack films animated tvseries animemusic',
} as const satisfies Partial<Record<MoodId, string>>;

export type GenreId = keyof typeof WORDS;

const GENRE_OF: ReadonlyMap<string, GenreId> = new Map(
  Object.entries(WORDS).flatMap(([genre, words]) =>
    words.split(' ').map((word) => [word, genre as GenreId] as const),
  ),
);
/** What takes a smaller part of somebody's music than this is not a favourite of theirs. */
const NOTICED = 0.05;

/** What the user listens to, the most of it first. An artist sounds like those they are put next to. */
export function genresOf(loved: readonly Loved[], kinOf: KinOf): GenreId[] {
  const shares = new Map<GenreId, number>();
  let total = 0;
  for (const { key, weight } of loved) {
    const near = (kinOf.get(key) ?? [])
      .map(({ genres }) => new Set(genres.flatMap((word) => GENRE_OF.get(word) ?? [])))
      .filter(({ size }) => size > 0);
    if (near.length === 0) continue;
    total += weight;
    for (const genres of near) {
      const share = weight / near.length / genres.size;
      for (const genre of genres) shares.set(genre, (shares.get(genre) ?? 0) + share);
    }
  }
  return [...shares]
    .filter(([, share]) => share >= total * NOTICED)
    .sort(([, a], [, b]) => b - a)
    .map(([genre]) => genre);
}

const SAVED = 'taste.genres';

/** Empty until the app knows the taste of the user. */
export const useGenres = create<{ genres: readonly GenreId[] }>()(() => ({
  genres: readJson<GenreId[]>(SAVED) ?? [],
}));

export function saveGenres(genres: readonly GenreId[]): void {
  useGenres.setState({ genres });
  writeJson(SAVED, genres);
}
