import { queryOptions } from '@tanstack/react-query';

import { allOpinions, careByArtist } from '@/db/taste';
import { artistKey, guestsIn, mainArtist, singersIn, singersOf, songName } from '@/providers/matching';
import type { Track } from '@/providers/types';

import type { Loved } from './engine';

/** An artist the user has come across in the app. */
export interface Familiar {
  name: string;
  care: number;
  /** Everything that stands on their songs: «MACAN», «MACAN, Jakone». */
  written: string[];
}

export interface Portrait {
  /** Everybody the user has come across, by the key of the name. */
  familiar: ReadonlyMap<string, Familiar>;
  /** Those who mean the most, the dearest first. */
  loved: Loved[];
  /** Keys of the artists the user has named themselves. */
  named: ReadonlySet<string>;
  /** Ids of the artists and songs the user does not want to be offered. */
  never: ReadonlySet<string>;
}

const DAY_MS = 86_400_000;
/** A song tells less about its guests than about whose it is. */
const GUEST = 0.35;
/** To ask for more of an artist means as much as to like a few of their songs. */
const ASKED_FOR = 15;
/** To look for an artist and open their page means almost as much as to like a song of theirs. */
const SOUGHT = 2.5;
/** After so many days it means half as much. */
const SOUGHT_FADES = 30;
/** Someone met once in the stream is not yet a favourite. */
const LOVED_FROM = 0.9;
const MOST_LOVED = 36;

export const artistOpinion = (key: string) => `artist:${key}`;
export const songOpinion = ({ artist, title }: Pick<Track, 'artist' | 'title'>) =>
  `song:${artistKey(mainArtist(artist))}|${songName(title)}`;

/** Whom the user listens to and how much each of them means. */
export async function drawPortrait(now = Date.now()): Promise<Portrait> {
  const [rows, opinions] = await Promise.all([careByArtist(now), allOpinions()]);
  const familiar = new Map<string, Familiar>();
  const add = (name: string, care: number, written?: string) => {
    const key = artistKey(name);
    if (!key) return key;
    const one = familiar.get(key) ?? { name, care: 0, written: [] };
    one.care += care;
    if (written !== undefined) one.written.push(written);
    familiar.set(key, one);
    return key;
  };
  for (const { artist, care } of rows) {
    const [main = artist, ...guests] = singersIn(artist);
    add(main, care, artist);
    for (const guest of guests) add(guest, care * GUEST);
  }
  const never = new Set<string>();
  const named = new Set<string>();
  for (const { id, verdict, name, saidAt } of opinions) {
    if (verdict === 'never') never.add(id);
    else if (verdict === 'more') named.add(add(name, ASKED_FOR));
    else add(name, SOUGHT * 0.5 ** ((now - saidAt) / (SOUGHT_FADES * DAY_MS)));
  }
  const loved = [...familiar]
    .filter(([key, { care }]) => care >= LOVED_FROM && !never.has(artistOpinion(key)))
    .sort(([, a], [, b]) => b.care - a.care)
    .slice(0, MOST_LOVED)
    // Four times as many songs do not mean that an artist is four times dearer.
    .map(([key, { name, care }]) => ({ key, name, weight: Math.sqrt(care) }));
  return { familiar, loved, named, never };
}

/** Read once for everything that is on the screen. */
export const portraitQuery = queryOptions({
  queryKey: ['library', 'history', 'portrait'],
  queryFn: () => drawPortrait(),
});

/** Songs of a namesake stand lower than those of somebody the user listens to: from 1 to 1.4. */
export function closenessTo({ familiar }: Pick<Portrait, 'familiar'>, artist: string): number {
  const care = familiar.get(artistKey(mainArtist(artist)))?.care ?? 0;
  return 1 + (0.4 * care) / (care + 6);
}

/** Ids of the artists and songs the user does not want to be offered. */
export async function refusals(): Promise<ReadonlySet<string>> {
  const all = await allOpinions();
  return new Set(all.flatMap(({ id, verdict }) => (verdict === 'never' ? id : [])));
}

/** Tells such songs from the others. */
export function isRefusedBy(never: ReadonlySet<string>): (track: Pick<Track, 'artist' | 'title'>) => boolean {
  if (never.size === 0) return () => false;
  const isNamed = (name: string) => never.has(artistOpinion(artistKey(name)));
  return (track) =>
    never.has(songOpinion(track)) ||
    [track.artist, guestsIn(track.title)].flatMap(singersIn).some(isNamed) ||
    singersOf(track).some(isNamed);
}

/** With fewer artists than this there is nothing to go by. */
export const FEWEST_ARTISTS = 2;

export async function knowsTaste(): Promise<boolean> {
  return (await drawPortrait()).loved.length >= FEWEST_ARTISTS;
}
