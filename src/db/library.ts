import {
  and,
  asc,
  between,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  max,
  ne,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';

import { wait } from '@/lib/wait';
import { artistKey, namesOf } from '@/providers/matching';
import type { CollectionRef, SourceId, Track } from '@/providers/types';

import { db } from './client';
import { forgetRemovals, noteRemovals } from './removals';
import {
  downloads,
  history,
  likes,
  lyrics,
  playlists,
  playlistTracks,
  tracks,
  type ListeningKind,
} from './schema';

type TrackRow = typeof tracks.$inferSelect;

export interface PlaylistSummary {
  id: number;
  title: string;
  /** What it is shown with: the user's own picture, the one of the service or that of its first song. */
  artworkUrl: string | null;
  ownCover: string | null;
  trackCount: number;
  /** The service it was imported from. */
  source: SourceId | null;
}

const DAY_MS = 86_400_000;

/** SQLite allows a limited number of parameters per query, and a song that is saved has nine of them. */
const BATCH = 80;
const MANY = 500;

/** In parts that fit into one query. */
export function idsOf(ids: readonly string[], size = MANY): string[][] {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += size) parts.push(ids.slice(i, i + size));
  return parts;
}

export function toTrack(row: TrackRow): Track {
  return {
    id: row.id,
    source: row.source,
    sourceId: row.sourceId,
    title: row.title,
    artist: row.artist,
    album: row.album ?? undefined,
    durationMs: row.durationMs,
    artworkUrl: row.artworkUrl ?? undefined,
    explicit: row.explicit ?? undefined,
  };
}

/** Thousands of songs come at once from another player. Between two parts the app answers to the finger. */
export async function saveTracks(items: readonly Track[]): Promise<void> {
  for (let i = 0; i < items.length; i += BATCH) {
    if (i > 0) await wait(0);
    await db
      .insert(tracks)
      .values(
        items.slice(i, i + BATCH).map((track) => ({
          id: track.id,
          source: track.source,
          sourceId: track.sourceId,
          title: track.title,
          artist: track.artist,
          album: track.album ?? null,
          durationMs: track.durationMs,
          artworkUrl: track.artworkUrl ?? null,
          explicit: track.explicit ?? null,
        })),
      )
      .onConflictDoUpdate({
        target: tracks.id,
        set: {
          title: sql`excluded.title`,
          artist: sql`excluded.artist`,
          // A later, poorer description must not erase what is already known.
          album: sql`coalesce(excluded.album, ${tracks.album})`,
          artworkUrl: sql`coalesce(excluded.artwork_url, ${tracks.artworkUrl})`,
          durationMs: sql`max(excluded.duration_ms, ${tracks.durationMs})`,
        },
      });
  }
}

/** A song the user has already come across. */
export async function savedTrack(id: string): Promise<Track | undefined> {
  const [row] = await db.select().from(tracks).where(eq(tracks.id, id));
  return row && toTrack(row);
}

/** The same for many songs, in the given order. */
export async function savedTracks(all: readonly string[]): Promise<Track[]> {
  const found = new Map<string, Track>();
  for (const ids of idsOf(all)) {
    if (found.size > 0) await wait(0);
    for (const row of await db.select().from(tracks).where(inArray(tracks.id, ids))) {
      found.set(row.id, toTrack(row));
    }
  }
  return all.flatMap((id) => found.get(id) ?? []);
}

/** How many songs the user has ever come across. */
export async function countTracks(): Promise<number> {
  return (await db.select({ songs: count() }).from(tracks))[0]?.songs ?? 0;
}

/** For a cover found after the track had been saved. */
export async function saveArtwork(trackId: string, artworkUrl: string): Promise<void> {
  await db
    .update(tracks)
    .set({ artworkUrl })
    .where(and(eq(tracks.id, trackId), isNull(tracks.artworkUrl)));
}

// Likes

export async function likedIds(): Promise<string[]> {
  return (await db.select({ id: likes.trackId }).from(likes)).map((row) => row.id);
}

/** The newest first; all of them unless `limit` is given. */
export async function likedTracks(limit = -1): Promise<Track[]> {
  const rows = await db
    .select()
    .from(likes)
    .innerJoin(tracks, eq(tracks.id, likes.trackId))
    .orderBy(desc(likes.addedAt))
    .limit(limit);
  return rows.map((row) => toTrack(row.tracks));
}

export async function setLiked(items: readonly Track[], liked: boolean): Promise<void> {
  if (!liked) {
    for (const ids of idsOf(items.map(({ id }) => id))) {
      await db.delete(likes).where(inArray(likes.trackId, ids));
    }
    await noteRemovals(items.map(({ id }) => `like:${id}`));
    return;
  }
  await saveTracks(items);
  await forgetRemovals(items.map(({ id }) => `like:${id}`));
  const now = Date.now();
  for (let i = 0; i < items.length; i += BATCH) {
    if (i > 0) await wait(0);
    await db
      .insert(likes)
      // The first one of a batch is the newest, so an imported list keeps its order.
      .values(items.slice(i, i + BATCH).map((track, n) => ({ trackId: track.id, addedAt: now - i - n })))
      .onConflictDoNothing();
  }
}

// Playlists

const firstCover = sql`(
  select t.artwork_url from playlist_tracks p join tracks t on t.id = p.track_id
  where p.playlist_id = ${playlists.id} and t.artwork_url is not null order by p.position limit 1
)`;

export async function allPlaylists(): Promise<PlaylistSummary[]> {
  return db
    .select({
      id: playlists.id,
      title: playlists.title,
      artworkUrl: sql<string | null>`coalesce(${playlists.ownCover}, ${playlists.artworkUrl}, ${firstCover})`,
      ownCover: playlists.ownCover,
      source: playlists.source,
      trackCount: count(playlistTracks.trackId),
    })
    .from(playlists)
    .leftJoin(playlistTracks, eq(playlistTracks.playlistId, playlists.id))
    .groupBy(playlists.id)
    .orderBy(desc(playlists.updatedAt));
}

export async function playlistById(id: number): Promise<(PlaylistSummary & { tracks: Track[] }) | null> {
  const [playlist] = await db.select().from(playlists).where(eq(playlists.id, id));
  if (!playlist) return null;
  const rows = await db
    .select()
    .from(playlistTracks)
    .innerJoin(tracks, eq(tracks.id, playlistTracks.trackId))
    .where(eq(playlistTracks.playlistId, id))
    .orderBy(asc(playlistTracks.position));
  const songs = rows.map((row) => toTrack(row.tracks));
  return {
    ...playlist,
    artworkUrl:
      playlist.ownCover ?? playlist.artworkUrl ?? songs.find((song) => song.artworkUrl)?.artworkUrl ?? null,
    trackCount: songs.length,
    tracks: songs,
  };
}

export function newUid(): string {
  const part = () => Math.floor(Math.random() * 0x1_0000_0000).toString(16);
  return `${Date.now().toString(16)}-${part()}-${part()}`;
}

async function uidOf(id: number): Promise<string | null> {
  const [row] = await db.select({ uid: playlists.uid }).from(playlists).where(eq(playlists.id, id));
  return row?.uid ?? null;
}

export async function createPlaylist(
  title: string,
  items: readonly Track[] = [],
  origin?: { ref?: CollectionRef; artworkUrl?: string },
): Promise<number> {
  const now = Date.now();
  const [created] = await db
    .insert(playlists)
    .values({
      title,
      uid: newUid(),
      createdAt: now,
      updatedAt: now,
      artworkUrl: origin?.artworkUrl ?? null,
      source: origin?.ref?.source,
      sourceKind: origin?.ref?.kind,
      sourceId: origin?.ref?.sourceId,
    })
    .returning({ id: playlists.id });
  if (!created) throw new Error('Playlist was not created');
  await addToPlaylist(created.id, items);
  return created.id;
}

/** The playlist made from this one of a service, if it has already been saved. */
export async function savedPlaylistId(ref: CollectionRef): Promise<number | null> {
  const [row] = await db
    .select({ id: playlists.id })
    .from(playlists)
    .where(
      and(
        eq(playlists.source, ref.source),
        eq(playlists.sourceKind, ref.kind),
        eq(playlists.sourceId, ref.sourceId),
      ),
    );
  return row?.id ?? null;
}

export async function addToPlaylist(playlistId: number, items: readonly Track[]): Promise<void> {
  if (items.length === 0) return;
  await saveTracks(items);
  const [last] = await db
    .select({ position: max(playlistTracks.position) })
    .from(playlistTracks)
    .where(eq(playlistTracks.playlistId, playlistId));
  const start = (last?.position ?? -1) + 1;
  for (let i = 0; i < items.length; i += BATCH) {
    await db
      .insert(playlistTracks)
      .values(
        items
          .slice(i, i + BATCH)
          .map((track, n) => ({ playlistId, trackId: track.id, position: start + i + n })),
      )
      .onConflictDoNothing();
  }
  const uid = await uidOf(playlistId);
  await forgetRemovals(items.map((track) => `in:${uid}:${track.id}`));
  await touch(playlistId);
}

/** Playlists stand in the order of their last change. */
async function touch(id: number): Promise<void> {
  await db.update(playlists).set({ updatedAt: Date.now() }).where(eq(playlists.id, id));
}

/** Puts a song in the place of another one; those between them move by one. */
export async function moveInPlaylist(playlistId: number, trackId: string, placeOf: string): Promise<void> {
  const isHere = eq(playlistTracks.playlistId, playlistId);
  const rows = await db
    .select({ id: playlistTracks.trackId, position: playlistTracks.position })
    .from(playlistTracks)
    .where(and(isHere, inArray(playlistTracks.trackId, [trackId, placeOf])));
  const from = rows.find(({ id }) => id === trackId)?.position;
  const to = rows.find(({ id }) => id === placeOf)?.position;
  if (from === undefined || to === undefined || from === to) return;
  const step = from < to ? -1 : 1;
  await db
    .update(playlistTracks)
    .set({
      position: sql`case ${playlistTracks.trackId} when ${trackId} then ${to} else ${playlistTracks.position} + ${step} end`,
    })
    .where(and(isHere, between(playlistTracks.position, Math.min(from, to), Math.max(from, to))));
  await touch(playlistId);
}

export async function removeFromPlaylist(playlistId: number, trackIds: readonly string[]): Promise<void> {
  const isHere = eq(playlistTracks.playlistId, playlistId);
  for (const ids of idsOf(trackIds)) {
    await db.delete(playlistTracks).where(and(isHere, inArray(playlistTracks.trackId, ids)));
  }
  const uid = await uidOf(playlistId);
  await noteRemovals(trackIds.map((trackId) => `in:${uid}:${trackId}`));
  await touch(playlistId);
}

/** Returns the own cover the playlist had until now: nothing needs that picture any more. */
export async function setOwnCover(id: number, ownCover: string | null): Promise<string | null> {
  const [before] = await db
    .select({ ownCover: playlists.ownCover })
    .from(playlists)
    .where(eq(playlists.id, id));
  const now = Date.now();
  await db.update(playlists).set({ ownCover, coverAt: now, updatedAt: now }).where(eq(playlists.id, id));
  return before?.ownCover ?? null;
}

export async function renamePlaylist(id: number, title: string): Promise<void> {
  const now = Date.now();
  await db.update(playlists).set({ title, namedAt: now, updatedAt: now }).where(eq(playlists.id, id));
}

export async function deletePlaylist(id: number): Promise<void> {
  const uid = await uidOf(id);
  await db.delete(playlists).where(eq(playlists.id, id));
  await noteRemovals([`list:${uid}`]);
}

// History

export async function addToHistory(track: Track, listenedMs: number, kind: ListeningKind): Promise<void> {
  await saveTracks([track]);
  await db
    .insert(history)
    .values({ trackId: track.id, playedAt: Date.now(), listenedMs: Math.round(listenedMs), kind });
}

/** Recently played, each track once: everything, or only what came to be heard in this way. */
export async function recentTracks(limit = 50, only?: ListeningKind): Promise<Track[]> {
  const last = max(history.playedAt);
  const rows = await db
    .select({ track: tracks, last })
    .from(history)
    .innerJoin(tracks, eq(tracks.id, history.trackId))
    .where(only ? eq(history.kind, only) : ne(history.kind, 'skipped'))
    .groupBy(history.trackId)
    .orderBy(desc(last))
    .limit(limit);
  return rows.map((row) => toTrack(row.track));
}

/** A few songs from the user's playlists, other ones every time. */
export async function someKeptTracks(limit: number): Promise<Track[]> {
  const rows = await db
    .select({ track: tracks })
    .from(playlistTracks)
    .innerJoin(tracks, eq(tracks.id, playlistTracks.trackId))
    .orderBy(sql`random()`)
    .limit(limit);
  return rows.map(({ track }) => toTrack(track));
}

/** What an artist is worth: a song put on by hand says more than one the app has offered. */
const CHOSEN = 1;
const OFFERED = 0.3;

/** Every artist heard since then, and how. Songs with two artists count for both. */
async function heardArtists(since: number) {
  const times = (kind: ListeningKind) => sql<number>`sum(${history.kind} = ${kind})`;
  return db
    .select({
      artist: tracks.artist,
      chosen: times('chosen'),
      offered: times('offered'),
      skipped: times('skipped'),
    })
    .from(history)
    .innerJoin(tracks, eq(tracks.id, history.trackId))
    .where(gte(history.playedAt, since))
    .groupBy(tracks.artist);
}

function likedArtists(): Promise<{ artist: string }[]> {
  return db
    .selectDistinct({ artist: tracks.artist })
    .from(likes)
    .innerJoin(tracks, eq(tracks.id, likes.trackId));
}

async function heardIds(now: number): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ id: history.trackId })
    .from(history)
    .where(and(gte(history.playedAt, now - 2 * DAY_MS), ne(history.kind, 'skipped')));
  return new Set(rows.map(({ id }) => id));
}

/** A song that was passed over does not come back for two months, a favourite one only takes a rest. */
async function skippedIds(now: number): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ id: history.trackId })
    .from(history)
    .leftJoin(likes, eq(likes.trackId, history.trackId))
    .where(
      and(
        eq(history.kind, 'skipped'),
        gte(history.playedAt, now - 60 * DAY_MS),
        or(isNull(likes.trackId), gte(history.playedAt, now - 3 * DAY_MS)),
      ),
    );
  return new Set(rows.map(({ id }) => id));
}

export interface Taste {
  /** Artists the user likes or often puts on. */
  artists: ReadonlySet<string>;
  /** Artists whose songs were offered and switched off more than once. */
  unwanted: ReadonlySet<string>;
  /** Ids of songs heard in the last days. */
  heard: ReadonlySet<string>;
  /** Ids of offered songs that were passed over. */
  skipped: ReadonlySet<string>;
}

export async function tasteOf(now = Date.now()): Promise<Taste> {
  const [liked, played, heard, skipped] = await Promise.all([
    likedArtists(),
    heardArtists(now - 30 * DAY_MS),
    heardIds(now),
    skippedIds(now),
  ]);
  const keys = (artist: string) => namesOf(artist).map(artistKey).filter(Boolean);
  const artists = new Set(
    [...liked, ...played.filter(({ chosen, offered }) => chosen * CHOSEN + offered * OFFERED >= 2)].flatMap(
      ({ artist }) => keys(artist),
    ),
  );
  const refusals = new Map<string, number>();
  for (const { artist, chosen, offered, skipped: times } of played) {
    for (const key of keys(artist)) {
      refusals.set(key, (refusals.get(key) ?? 0) + times - chosen - offered);
    }
  }
  const unwanted = [...refusals].flatMap(([key, times]) => (times >= 2 && !artists.has(key) ? key : []));
  return { artists, unwanted: new Set(unwanted), heard, skipped };
}

export async function clearHistory(): Promise<void> {
  await db.delete(history);
  await noteRemovals(['history']);
}

export async function downloadedTracks(): Promise<Track[]> {
  const rows = await db
    .select()
    .from(downloads)
    .innerJoin(tracks, eq(tracks.id, downloads.trackId))
    .orderBy(desc(downloads.addedAt));
  return rows.map((row) => toTrack(row.tracks));
}

/** The same songs, but only their ids. */
export async function downloadedIds(): Promise<string[]> {
  const rows = await db.select({ id: downloads.trackId }).from(downloads).orderBy(desc(downloads.addedAt));
  return rows.map(({ id }) => id);
}

export async function rememberDownloads(items: readonly Track[]): Promise<void> {
  await saveTracks(items);
  await forgetRemovals(items.map(({ id }) => `down:${id}`));
  const now = Date.now();
  for (let i = 0; i < items.length; i += BATCH) {
    if (i > 0) await wait(0);
    await db
      .insert(downloads)
      .values(items.slice(i, i + BATCH).map((track, n) => ({ trackId: track.id, addedAt: now - i - n })))
      .onConflictDoNothing();
  }
}

/** Downloaded songs whose lyrics have not been looked for yet. */
export async function downloadsWithoutLyrics(): Promise<Track[]> {
  const rows = await db
    .select({ track: tracks })
    .from(downloads)
    .innerJoin(tracks, eq(tracks.id, downloads.trackId))
    .leftJoin(lyrics, eq(lyrics.trackId, downloads.trackId))
    // An update of the app has learned to find more of them, so what was not found before is looked for again.
    .where(or(isNull(lyrics.trackId), eq(lyrics.checkedAt, 0)));
  return rows.map(({ track }) => toTrack(track));
}

/** Words of songs that are in no list and have not been played for long. They can be found again. */
export async function forgetLyrics(before: number): Promise<void> {
  const played = db.select({ id: history.trackId }).from(history).where(gte(history.playedAt, before));
  await db
    .delete(lyrics)
    .where(
      and(
        lt(lyrics.checkedAt, before),
        // Those the user has moved by hand cannot be found again.
        eq(lyrics.shiftMs, 0),
        notInArray(lyrics.trackId, played),
        ...[likes, playlistTracks, downloads].map((list) =>
          notInArray(lyrics.trackId, db.select({ id: list.trackId }).from(list)),
        ),
      ),
    );
}

export async function forgetDownloads(all: readonly string[]): Promise<void> {
  for (const [n, ids] of idsOf(all, 200).entries()) {
    if (n > 0) await wait(0);
    await db.delete(downloads).where(inArray(downloads.trackId, ids));
  }
  await noteRemovals(all.map((id) => `down:${id}`));
}
