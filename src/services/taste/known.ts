import { tasteOf, type Taste } from '@/db/library';
import { titlesBy } from '@/db/taste';
import { wait } from '@/lib/wait';
import { artistKey, isSameSong, mainArtist, songName } from '@/providers/matching';
import type { Track } from '@/providers/types';

import { isRealSong, type Known } from './engine';
import { artistOpinion, isRefusedBy, type Portrait } from './portrait';

export const keyOf = (artist: string) => artistKey(mainArtist(artist));
export const songId = (track: Track) => `${keyOf(track.artist)}|${songName(track.title)}`;
export const idsOf = (tracks: readonly Track[]) => new Set(tracks.map(songId));

const PORTION = 60;

/** Gets to know the names of many songs little by little. After that they are compared in no time. */
export async function readNames(tracks: readonly Track[]): Promise<void> {
  for (let i = 0; i < tracks.length; i += PORTION) {
    await wait(0);
    tracks.slice(i, i + PORTION).forEach((track) => isRealSong(track) && songId(track));
  }
  await wait(0);
}

/** Someone met once in the stream is still a stranger. */
const KNOWN_FROM = 0.9;

export const isKnown = ({ familiar, never }: Portrait, key: string) =>
  (familiar.get(key)?.care ?? 0) >= KNOWN_FROM || never.has(artistOpinion(key));

/** For what the app is about to offer: nothing the user has refused, and less of what they switch off. */
export function welcomeTo(never: ReadonlySet<string>, { unwanted, skipped }: Taste): Known['welcome'] {
  const isRefused = isRefusedBy(never);
  return (track, artist) => (skipped.has(track.id) || isRefused(track) ? 0 : unwanted.has(artist) ? 0.15 : 1);
}

/** Which of these songs the user has already come across, and which must not be offered. */
export async function knownTo(portrait: Portrait, tracks: readonly Track[]): Promise<Known> {
  const names = [...new Set(tracks.map(({ artist }) => keyOf(artist)))];
  const rows = await titlesBy(names.flatMap((key) => portrait.familiar.get(key)?.written ?? []));
  const songs = new Map<string, string[]>();
  for (const { artist, title } of rows) {
    const key = keyOf(artist);
    const names = songs.get(key);
    if (names) names.push(songName(title));
    else songs.set(key, [songName(title)]);
  }
  return {
    hasSong: (artist, name) => songs.get(artist)?.some((other) => isSameSong(other, name)) ?? false,
    hasArtist: (artist) => isKnown(portrait, artist),
    welcome: welcomeTo(portrait.never, await tasteOf()),
  };
}
