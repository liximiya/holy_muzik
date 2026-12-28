import { count, eq, inArray } from 'drizzle-orm';

import type { Track } from '@/providers/types';

import { db } from './client';
import { idsOf } from './library';
import { noteRemovals } from './removals';
import {
  downloads,
  history,
  likes,
  lyrics,
  matches,
  phoneSongs,
  playlists,
  playlistTracks,
  tracks,
} from './schema';

export type PhoneChange = typeof phoneSongs.$inferSelect;
export type OwnWords = Partial<Pick<PhoneChange, 'title' | 'artist' | 'ownCover'>>;

/** What the user has changed about the songs of the phone, by the ids of the songs. */
export async function phoneChanges(): Promise<ReadonlyMap<string, PhoneChange>> {
  const rows = await db.select().from(phoneSongs);
  return new Map(rows.map((row) => [row.trackId, row]));
}

/** Keeps the user's own name or cover of a song. Returns the picture that is not needed any more. */
export async function keepWords(trackId: string, words: OwnWords): Promise<string | null> {
  const [before] = await db
    .select({ ownCover: phoneSongs.ownCover })
    .from(phoneSongs)
    .where(eq(phoneSongs.trackId, trackId));
  await db
    .insert(phoneSongs)
    .values({ trackId, ...words })
    .onConflictDoUpdate({ target: phoneSongs.trackId, set: words });
  const isReplaced = words.ownCover !== undefined && words.ownCover !== before?.ownCover;
  return isReplaced ? (before?.ownCover ?? null) : null;
}

/** The song is called again as its file says. */
export function forgetWords(trackId: string): Promise<string | null> {
  return keepWords(trackId, { title: null, artist: null, ownCover: null });
}

export async function setHidden(trackIds: readonly string[], isHidden: boolean): Promise<void> {
  for (const ids of idsOf(trackIds, 100)) {
    await db
      .insert(phoneSongs)
      .values(ids.map((trackId) => ({ trackId, isHidden })))
      .onConflictDoUpdate({ target: phoneSongs.trackId, set: { isHidden } });
  }
}

export async function countHidden(): Promise<number> {
  const [row] = await db.select({ songs: count() }).from(phoneSongs).where(eq(phoneSongs.isHidden, true));
  return row?.songs ?? 0;
}

/** Another name or cover for a song that is already kept somewhere. */
export async function describeTrack({ id, title, artist, artworkUrl }: Track): Promise<void> {
  await db
    .update(tracks)
    .set({ title, artist, artworkUrl: artworkUrl ?? null })
    .where(eq(tracks.id, id));
}

/** Its words were looked for by the name it had before. */
export async function forgetLyrics(trackId: string): Promise<void> {
  await db.delete(lyrics).where(eq(lyrics.trackId, trackId));
}

/** Takes songs out of the likes, the playlists and the history: nothing in the app knows of them any more. */
export async function forgetTracks(trackIds: readonly string[]): Promise<void> {
  for (const ids of idsOf(trackIds)) {
    const places = await db
      .select({ id: playlistTracks.trackId, uid: playlists.uid })
      .from(playlistTracks)
      .innerJoin(playlists, eq(playlists.id, playlistTracks.playlistId))
      .where(inArray(playlistTracks.trackId, ids));
    // Another device may still have them, and must not bring them back.
    await noteRemovals([...ids.map((id) => `like:${id}`), ...places.map(({ id, uid }) => `in:${uid}:${id}`)]);
    await db.delete(likes).where(inArray(likes.trackId, ids));
    await db.delete(playlistTracks).where(inArray(playlistTracks.trackId, ids));
    await db.delete(history).where(inArray(history.trackId, ids));
    await db.delete(downloads).where(inArray(downloads.trackId, ids));
    await db.delete(lyrics).where(inArray(lyrics.trackId, ids));
    await db.delete(matches).where(inArray(matches.trackId, ids));
    await db.delete(tracks).where(inArray(tracks.id, ids));
  }
}

/** Their files are gone as well. Returns the pictures nobody needs any more. */
export async function forgetChanges(trackIds: readonly string[]): Promise<string[]> {
  const covers: string[] = [];
  for (const ids of idsOf(trackIds)) {
    const isAmong = inArray(phoneSongs.trackId, ids);
    const rows = await db.select({ ownCover: phoneSongs.ownCover }).from(phoneSongs).where(isAmong);
    covers.push(...rows.flatMap(({ ownCover }) => ownCover ?? []));
    await db.delete(phoneSongs).where(isAmong);
  }
  return covers;
}
