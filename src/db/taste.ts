import { and, count, desc, eq, gte, inArray, isNull, like, lt, or, sql, type SQL } from 'drizzle-orm';

import type { Track } from '@/providers/types';

import { db } from './client';
import { toTrack } from './library';
import { forgetRemovals, noteRemovals } from './removals';
import {
  advice,
  downloads,
  history,
  likes,
  mixes,
  opinions,
  playlistTracks,
  tracks,
  type ListeningKind,
  type Verdict,
} from './schema';

const DAY_MS = 86_400_000;
const MANY = 400;
/** A song in two playlists or liked, however long ago, is a favourite one. */
const LOVED = 0.9;
const FORGOTTEN_MS = 45 * DAY_MS;
const NEW_LIKES = 60;
const OFTEN = 3;

/**
 * What every song means to the user, counted by the database itself: a library of ten thousand
 * songs must not pass through the script.
 *
 * A like is the strongest word. The newest likes tell more about today than the thousandth one,
 * and their order is known even for an imported list. Then come listening to the end, again and
 * again, and the place in a playlist or among the downloads. A song that was offered and heard
 * says a little, one that was switched off speaks against itself.
 */
function careFor(now: number) {
  const liked = db
    .select({
      id: likes.trackId,
      place: sql<number>`row_number() over (order by ${likes.addedAt} desc)`.as('place'),
    })
    .from(likes)
    .as('liked');
  const kept = db
    .select({ id: playlistTracks.trackId, times: count().as('times') })
    .from(playlistTracks)
    .groupBy(playlistTracks.trackId)
    .as('kept');
  const fresh = sql`case
    when ${history.playedAt} >= ${now - 7 * DAY_MS} then 1.0
    when ${history.playedAt} >= ${now - 30 * DAY_MS} then 0.6
    when ${history.playedAt} >= ${now - 90 * DAY_MS} then 0.35
    else 0.15 end`;
  const times = (kind: ListeningKind, name: string) =>
    sql<number>`sum((${history.kind} = ${kind}) * ${fresh})`.as(name);
  const heard = db
    .select({
      id: history.trackId,
      chosen: times('chosen', 'chosen'),
      offered: times('offered', 'offered'),
      skipped: times('skipped', 'skipped'),
      last: sql<number>`max(case when ${history.kind} != 'skipped' then ${history.playedAt} end)`.as('last'),
    })
    .from(history)
    .where(gte(history.playedAt, now - 365 * DAY_MS))
    .groupBy(history.trackId)
    .as('heard');

  /** Each new time adds less than the one before: after x of them, `most` · x / (x + half). */
  const upTo = (most: number, half: number, value: SQL.Aliased<number>) =>
    sql`${most} * coalesce(${value}, 0) / (coalesce(${value}, 0) + ${half})`;
  const care = sql<number>`(
    case when ${liked.id} is null then 0 else 3.0 * (0.3 + 0.7 / (1 + ${liked.place} / 250.0)) end
    + min(coalesce(${kept.times}, 0), 2) * 0.9
    + (${downloads.trackId} is not null) * 0.8
    + ${upTo(4, 4, heard.chosen)}
    + ${upTo(1, 3, heard.offered)}
    - case when ${liked.id} is null then 0.8 * coalesce(${heard.skipped}, 0) else 0 end
  )`;
  return { liked, kept, heard, care };
}

export interface ArtistCare {
  /** As it is written on the songs: «MACAN, Jakone». */
  artist: string;
  care: number;
  songs: number;
}

/** Everybody the user has listened to or kept, and how dear their songs are. */
export async function careByArtist(now = Date.now()): Promise<ArtistCare[]> {
  const { liked, kept, heard, care } = careFor(now);
  return db
    .select({
      artist: tracks.artist,
      care: sql<number>`sum(max(${care}, 0))`,
      songs: count(),
    })
    .from(tracks)
    .leftJoin(liked, eq(liked.id, tracks.id))
    .leftJoin(kept, eq(kept.id, tracks.id))
    .leftJoin(heard, eq(heard.id, tracks.id))
    .leftJoin(downloads, eq(downloads.trackId, tracks.id))
    .groupBy(tracks.artist);
}

export interface OwnSong {
  track: Track;
  care: number;
  /** When it was heard last during a year. */
  last: number | null;
}

/** The user's own songs of these artists, the dearest first. The names are as they stand on the songs. */
export async function songsBy(
  artists: readonly string[],
  limit: number,
  now = Date.now(),
): Promise<OwnSong[]> {
  const { liked, kept, heard, care } = careFor(now);
  const found: OwnSong[] = [];
  for (let i = 0; i < artists.length; i += MANY) {
    const rows = await db
      .select({ track: tracks, care, last: heard.last })
      .from(tracks)
      .leftJoin(liked, eq(liked.id, tracks.id))
      .leftJoin(kept, eq(kept.id, tracks.id))
      .leftJoin(heard, eq(heard.id, tracks.id))
      .leftJoin(downloads, eq(downloads.trackId, tracks.id))
      .where(and(inArray(tracks.artist, artists.slice(i, i + MANY)), sql`${care} > 0`))
      .orderBy(desc(care))
      .limit(limit);
    found.push(...rows.map((row) => ({ track: toTrack(row.track), care: row.care, last: row.last })));
  }
  return found.sort((a, b) => b.care - a.care).slice(0, limit);
}

/** Songs the user loves and has not heard for a long time. Those liked just now are not forgotten yet. */
export async function forgottenSongs(limit: number, now = Date.now()): Promise<OwnSong[]> {
  const { liked, kept, heard, care } = careFor(now);
  const rows = await db
    .select({ track: tracks, care, last: heard.last })
    .from(tracks)
    .leftJoin(liked, eq(liked.id, tracks.id))
    .leftJoin(kept, eq(kept.id, tracks.id))
    .leftJoin(heard, eq(heard.id, tracks.id))
    .leftJoin(downloads, eq(downloads.trackId, tracks.id))
    .where(
      and(
        sql`${care} >= ${LOVED}`,
        or(isNull(heard.last), lt(heard.last, now - FORGOTTEN_MS)),
        or(isNull(liked.place), sql`${liked.place} > ${NEW_LIKES}`),
      ),
    )
    .orderBy(desc(care))
    .limit(limit);
  return rows.map((row) => ({ track: toTrack(row.track), care: row.care, last: row.last }));
}

/** What the user puts on again and again, the most often first. */
export async function repeatedSongs(limit: number, now = Date.now()): Promise<Track[]> {
  const times = count();
  const rows = await db
    .select({ track: tracks, times })
    .from(history)
    .innerJoin(tracks, eq(tracks.id, history.trackId))
    .where(and(eq(history.kind, 'chosen'), gte(history.playedAt, now - 30 * DAY_MS)))
    .groupBy(history.trackId)
    .having(gte(times, OFTEN))
    .orderBy(desc(times))
    .limit(limit);
  return rows.map(({ track }) => toTrack(track));
}

/** Names of all the songs of these artists the user has ever come across, liked or not. */
export async function titlesBy(artists: readonly string[]): Promise<{ artist: string; title: string }[]> {
  const found: { artist: string; title: string }[] = [];
  for (let i = 0; i < artists.length; i += MANY) {
    const rows = await db
      .select({ artist: tracks.artist, title: tracks.title })
      .from(tracks)
      .where(inArray(tracks.artist, artists.slice(i, i + MANY)));
    found.push(...rows);
  }
  return found;
}

/** Some songs by an artist that the user has come across. */
export async function titlesOf(name: string): Promise<string[]> {
  const rows = await db
    .select({ title: tracks.title })
    .from(tracks)
    .where(or(like(tracks.artist, name), like(tracks.artist, `${name},%`)))
    .limit(60);
  return rows.map(({ title }) => title);
}

/** What the user has just heard, switched off or liked, the latest first. */
export async function reactionsSince(
  since: number,
): Promise<{ track: Track; kind: ListeningKind | 'liked'; at: number }[]> {
  const [heard, liked] = await Promise.all([
    db
      .select({ track: tracks, kind: history.kind, at: history.playedAt })
      .from(history)
      .innerJoin(tracks, eq(tracks.id, history.trackId))
      .where(gte(history.playedAt, since))
      .orderBy(desc(history.playedAt))
      .limit(80),
    db
      .select({ track: tracks, at: likes.addedAt })
      .from(likes)
      .innerJoin(tracks, eq(tracks.id, likes.trackId))
      .where(gte(likes.addedAt, since))
      .orderBy(desc(likes.addedAt))
      .limit(20),
  ]);
  return [...heard, ...liked.map((row) => ({ ...row, kind: 'liked' as const }))]
    .map(({ track, kind, at }) => ({ track: toTrack(track), kind, at }))
    .sort((a, b) => b.at - a.at);
}

// What the user has said outright

export interface Opinion {
  id: string;
  verdict: Verdict;
  name: string;
  artworkUrl: string | null;
  saidAt: number;
}

export function allOpinions(): Promise<Opinion[]> {
  return Promise.resolve(
    db
      .select({
        id: opinions.id,
        verdict: opinions.verdict,
        name: opinions.name,
        artworkUrl: opinions.artworkUrl,
        saidAt: opinions.saidAt,
      })
      .from(opinions)
      .orderBy(desc(opinions.saidAt)),
  );
}

export async function saveOpinion(opinion: Omit<Opinion, 'saidAt'>, now = Date.now()): Promise<void> {
  const { id, verdict, name, artworkUrl } = opinion;
  const values = { id, verdict, name, artworkUrl, saidAt: now };
  await db
    .insert(opinions)
    .values(values)
    .onConflictDoUpdate({
      target: opinions.id,
      set: values,
      // To look for somebody does not take back what was said about them.
      setWhere: verdict === 'sought' ? eq(opinions.verdict, 'sought') : undefined,
    });
  await forgetRemovals([`said:${id}`]);
}

export async function forgetOpinion(id: string): Promise<void> {
  await db.delete(opinions).where(eq(opinions.id, id));
  await noteRemovals([`said:${id}`]);
}

// Playlists put together by the app

export interface Mix {
  id: string;
  madeAt: number;
  /** The artists it has grown out of. */
  names: string[];
  artworkUrl: string | null;
}

export async function allMixes(): Promise<Mix[]> {
  const rows = await db
    .select({ id: mixes.id, madeAt: mixes.madeAt, names: mixes.names, artworkUrl: mixes.artworkUrl })
    .from(mixes);
  return rows.map((row) => ({ ...row, names: JSON.parse(row.names) as string[] }));
}

export async function tracksOfMix(id: string): Promise<Track[]> {
  const [row] = await db.select({ tracks: mixes.tracks }).from(mixes).where(eq(mixes.id, id));
  return row ? (JSON.parse(row.tracks) as Track[]) : [];
}

export async function saveMix(mix: Mix, songs: readonly Track[]): Promise<void> {
  const values = { ...mix, names: JSON.stringify(mix.names), tracks: JSON.stringify(songs) };
  await db.insert(mixes).values(values).onConflictDoUpdate({ target: mixes.id, set: values });
}

export async function forgetMixes(ids: readonly string[]): Promise<void> {
  if (ids.length > 0) await db.delete(mixes).where(inArray(mixes.id, [...ids]));
}

// What services have answered

export async function savedAdvice<T>(id: string, notBefore: number): Promise<T | null> {
  const [row] = await db
    .select({ answer: advice.answer })
    .from(advice)
    .where(and(eq(advice.id, id), gte(advice.askedAt, notBefore)));
  return row ? (JSON.parse(row.answer) as T) : null;
}

export async function saveAdvice(id: string, answer: unknown): Promise<void> {
  const values = { id, askedAt: Date.now(), answer: JSON.stringify(answer) };
  await db.insert(advice).values(values).onConflictDoUpdate({ target: advice.id, set: values });
}

/** All the answers to questions of one kind. */
export async function answersSince<T>(kind: string, since: number): Promise<T[]> {
  const rows = await db
    .select({ answer: advice.answer })
    .from(advice)
    .where(and(like(advice.id, `${kind}%`), gte(advice.askedAt, since)));
  return rows.map(({ answer }) => JSON.parse(answer) as T);
}

export async function forgetAdvice(before: number): Promise<void> {
  await db.delete(advice).where(lt(advice.askedAt, before));
}
