import { and, asc, count, desc, eq, inArray, isNotNull, like, min, ne, not, or, sql, sum } from 'drizzle-orm';

import { mergeOrder } from '@/lib/mergeOrder';
import { wait } from '@/lib/wait';
import { isReceived, RECEIVED, type CollectionKind, type SourceId, type Track } from '@/providers/types';

import { db } from './client';
import { idsOf, saveTracks, toTrack } from './library';
import { forgetLyrics } from './phone';
import { allRemovals } from './removals';
import {
  downloads,
  history,
  likes,
  lyrics,
  opinions,
  phoneSongs,
  playlists,
  playlistTracks,
  removals,
  tracks,
  type ListeningKind,
} from './schema';
import type { Opinion } from './taste';

/** A playlist as it is told to another device. */
export interface SharedList {
  uid: string;
  title: string;
  namedAt: number;
  coverAt: number;
  /** The user has given it a picture. The picture itself is sent only if it is asked for. */
  hasCover: boolean;
  artworkUrl: string | null;
  createdAt: number;
  updatedAt: number;
  source: SourceId | null;
  sourceKind: CollectionKind | null;
  sourceId: string | null;
  songs: string[];
}

/** Everything the user has gathered. Files of a television or a computer itself are left out. */
export interface Library {
  tracks: Track[];
  likes: [id: string, addedAt: number][];
  lists: SharedList[];
  history: [id: string, playedAt: number, listenedMs: number, kind: ListeningKind][];
  opinions: Opinion[];
  /** Covers of the files of the phone: whenever one of them is another, the picture is asked for again. */
  looks?: Record<string, string>;
}

export type SharedLyrics = typeof lyrics.$inferSelect;

const BATCH = 80;
/** Enough for «Recent» and for the taste of a year. */
const HEARD = 5000;

const LOCAL = 'local:';
const isFile = eq(tracks.source, 'local');
const hasCome = like(tracks.sourceId, `${RECEIVED}%`);

/**
 * The phone also tells about its own files, and `me` is its name. The same number may belong to
 * another song on another device, so outside a file is called by the phone and its number there.
 */
const sharedBy = (me: string | null) => or(ne(tracks.source, 'local'), me === null ? hasCome : not(hasCome));

const outside = (id: string, me: string | null) =>
  me !== null && id.startsWith(LOCAL) ? `${LOCAL}${RECEIVED}${me}.${id.slice(LOCAL.length)}` : id;

/** What the song is called on the phone itself, or null if it is a file of another phone. */
export function atHome(id: string, me: string | null): string | null {
  if (me === null || !id.startsWith(LOCAL + RECEIVED)) return id;
  const start = `${LOCAL}${RECEIVED}${me}.`;
  return id.startsWith(start) ? LOCAL + id.slice(start.length) : null;
}

const called = (track: Track, id: string): Track =>
  // A picture has another address on every device.
  track.source === 'local'
    ? { ...track, id, sourceId: id.slice(LOCAL.length), artworkUrl: undefined }
    : track;

function libraryAtHome(theirs: Library, me: string | null): Library {
  if (me === null) return theirs;
  const home = <Row extends [id: string, ...rest: unknown[]]>(rows: Row[]) =>
    rows.flatMap(([id, ...rest]) => {
      const own = atHome(id, me);
      return own === null ? [] : [[own, ...rest] as unknown as Row];
    });
  return {
    ...theirs,
    tracks: theirs.tracks.flatMap((track) => {
      const id = atHome(track.id, me);
      return id === null ? [] : [called(track, id)];
    }),
    likes: home(theirs.likes),
    history: home(theirs.history),
    lists: theirs.lists.map((list) => ({ ...list, songs: list.songs.flatMap((id) => atHome(id, me) ?? []) })),
  };
}

export async function readLibrary(me: string | null = null): Promise<Library> {
  const isShared = sharedBy(me);
  const liked = await db
    .select({ id: likes.trackId, at: likes.addedAt })
    .from(likes)
    .innerJoin(tracks, eq(tracks.id, likes.trackId))
    .where(isShared)
    .orderBy(desc(likes.addedAt));
  const allHeard = await db
    .select({ id: history.trackId, at: history.playedAt, ms: history.listenedMs, kind: history.kind })
    .from(history)
    .innerJoin(tracks, eq(tracks.id, history.trackId))
    .where(isShared)
    .orderBy(desc(history.playedAt))
    .limit(HEARD);
  const places = await db
    .select({ list: playlistTracks.playlistId, id: playlistTracks.trackId })
    .from(playlistTracks)
    .innerJoin(tracks, eq(tracks.id, playlistTracks.trackId))
    .where(isShared)
    .orderBy(asc(playlistTracks.playlistId), asc(playlistTracks.position));
  // Of the files only those the user has chosen go to other devices.
  const chosen = new Set([...liked, ...places].map(({ id }) => id));
  const heard = allHeard.filter(({ id }) => !id.startsWith(LOCAL) || chosen.has(id));
  const songs = new Map<number, string[]>();
  for (const { list, id } of places) {
    const known = songs.get(list);
    if (known) known.push(id);
    else songs.set(list, [id]);
  }
  const lists = (await db.select().from(playlists).where(isNotNull(playlists.uid))).map(
    ({ id, uid, ownCover, ...list }): SharedList => ({
      ...list,
      uid: uid ?? '',
      hasCover: ownCover !== null,
      songs: (songs.get(id) ?? []).map((song) => outside(song, me)),
    }),
  );
  const said = await db.select().from(opinions);

  const ids = [...new Set([...liked, ...heard, ...places].map(({ id }) => id))];
  const about: Track[] = [];
  for (const part of idsOf(ids)) {
    about.push(...(await db.select().from(tracks).where(inArray(tracks.id, part))).map(toTrack));
    await wait(0);
  }
  const looks = about.flatMap(({ id, source, artworkUrl }) =>
    me !== null && source === 'local' && artworkUrl ? [[outside(id, me), artworkUrl] as const] : [],
  );
  return {
    tracks: about.map((track) => called(track, outside(track.id, me))),
    looks: Object.fromEntries(looks),
    likes: liked.map(({ id, at }) => [outside(id, me), at]),
    lists,
    history: heard.map(({ id, at, ms, kind }) => [outside(id, me), at, ms, kind]),
    opinions: said,
  };
}

/** Changes whenever something in the library does. Costs next to nothing, unlike the library itself. */
export async function stampOf(): Promise<string> {
  const rows = [
    await db.select({ n: count(), sum: sum(likes.addedAt) }).from(likes),
    await db
      .select({
        n: count(),
        sum: sum(sql`${playlists.updatedAt} + ${playlists.namedAt} + ${playlists.coverAt}`),
      })
      .from(playlists),
    await db.select({ n: count(), sum: sum(playlistTracks.position) }).from(playlistTracks),
    await db.select({ n: count(), sum: sum(history.playedAt) }).from(history),
    await db.select({ n: count(), sum: sum(opinions.saidAt) }).from(opinions),
    await db.select({ n: count(), sum: sum(downloads.addedAt) }).from(downloads),
  ];
  const words = JSON.stringify(await db.select().from(phoneSongs).orderBy(asc(phoneSongs.trackId)));
  let sign = 0;
  for (let i = 0; i < words.length; i++) sign = (Math.imul(sign, 31) + words.charCodeAt(i)) | 0;
  return [...rows.map(([row]) => `${row?.n ?? 0}:${row?.sum ?? 0}`), sign].join(' ');
}

export interface Merged {
  /** How many songs have come into the liked ones and the playlists. */
  songs: number;
  /** Playlists whose picture is better on the other device. */
  covers: string[];
  /** Songs that were here already and are called differently now. */
  renewed: string[];
}

/**
 * Takes everything that is there and not here. Nothing is ever deleted, and what the user has
 * taken out here does not come back. `follows`: where both are right the other device decides, so
 * that after an exchange in both directions the two are the same.
 */
export async function mergeLibrary(
  library: Library,
  { follows, me = null }: { follows: boolean; me?: string | null },
): Promise<Merged> {
  const theirs = libraryAtHome(library, me);
  const removed = await allRemovals();
  const songs = new Map(theirs.tracks.map((track) => [track.id, track]));
  /** Songs are written down only when something here needs them. */
  const saved = new Set<string>();
  const need = async (ids: readonly string[]) => {
    const missing = ids.filter((id) => !saved.has(id));
    missing.forEach((id) => saved.add(id));
    await saveTracks(missing.flatMap((id) => songs.get(id) ?? []));
  };
  const came = new Set<string>();

  const renewed = follows ? await renew() : [];
  await mergeLikes();
  const covers = await mergeLists();
  await mergeHistory();
  await mergeOpinions();
  return { songs: came.size, covers, renewed };

  /** Songs that are already here are called as they are on the phone. */
  async function renew(): Promise<string[]> {
    const changed: Track[] = [];
    for (const ids of idsOf([...songs.keys()])) {
      for (const own of await db.select().from(tracks).where(inArray(tracks.id, ids))) {
        const their = songs.get(own.id);
        if (!their) continue;
        const isRenamed = their.title !== own.title || their.artist !== own.artist;
        const isSame =
          !isRenamed &&
          (their.album ?? own.album) === own.album &&
          (their.artworkUrl ?? own.artworkUrl) === own.artworkUrl;
        if (isSame) continue;
        changed.push(their);
        // Its words were looked for by the name it had before.
        if (isRenamed && isReceived(their)) await forgetLyrics(own.id);
      }
      await wait(0);
    }
    await saveTracks(changed);
    return changed.map(({ id }) => id);
  }

  async function mergeLikes() {
    const ours = new Map(
      (await db.select().from(likes)).map(({ trackId, addedAt }) => [trackId, addedAt] as const),
    );
    const fresh = theirs.likes.filter(([id, at]) => {
      if (!songs.has(id) || at <= (removed.get(`like:${id}`) ?? -1)) return false;
      const own = ours.get(id);
      return own === undefined || (follows && own !== at);
    });
    await need(fresh.map(([id]) => id));
    for (const part of partsOf(fresh)) {
      await db
        .insert(likes)
        .values(part.map(([trackId, addedAt]) => ({ trackId, addedAt })))
        .onConflictDoUpdate({ target: likes.trackId, set: { addedAt: sql`excluded.added_at` } });
    }
    for (const [id] of fresh) if (!ours.has(id)) came.add(id);
  }

  async function mergeLists(): Promise<string[]> {
    const ours = await db.select().from(playlists);
    const free = new Set(ours);
    const wanted: string[] = [];
    const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    const take = (isIt: (list: (typeof ours)[number]) => boolean) => {
      const found = [...free].find(isIt);
      if (found) free.delete(found);
      return found;
    };
    // Those known by their names on both devices first: a namesake must not take their place.
    const pairs = new Map(theirs.lists.map((list) => [list, take(({ uid }) => uid === list.uid)]));
    for (const list of theirs.lists) {
      if (pairs.get(list) || removed.has(`list:${list.uid}`)) continue;
      const own =
        (list.sourceId !== null &&
          take(
            (one) =>
              one.source === list.source &&
              one.sourceKind === list.sourceKind &&
              one.sourceId === list.sourceId,
          )) ||
        take((one) => (one.sourceId === null || list.sourceId === null) && sameName(one.title, list.title));
      if (own) pairs.set(list, own);
    }
    for (const list of theirs.lists) {
      if (removed.has(`list:${list.uid}`)) continue;
      if (await mergeList(list, pairs.get(list))) wanted.push(list.uid);
    }
    return wanted;
  }

  /** Answers whether their picture is wanted. */
  async function mergeList(list: SharedList, own: typeof playlists.$inferSelect | undefined) {
    const { songs: order, hasCover, ...about } = list;
    if (own && own.uid !== list.uid && follows) await rename(own.uid, list.uid);
    const uid = own && !follows ? own.uid : list.uid;
    const isIn = (id: string) =>
      songs.has(id) && !removed.has(`in:${list.uid}:${id}`) && !removed.has(`in:${own?.uid}:${id}`);
    const their = order.filter(isIn);
    let id = own?.id;
    if (id === undefined) {
      const [created] = await db
        .insert(playlists)
        // The picture has not come yet.
        .values({ ...about, coverAt: 0 })
        .returning({ id: playlists.id });
      id = created?.id;
    }
    if (id === undefined) return false;

    const rows = await db
      .select({ id: playlistTracks.trackId, place: playlistTracks.position })
      .from(playlistTracks)
      .where(eq(playlistTracks.playlistId, id))
      .orderBy(asc(playlistTracks.position));
    const our = rows.map((row) => row.id);
    const isTheirOrder = follows || list.updatedAt > (own?.updatedAt ?? 0);
    const next = isTheirOrder ? mergeOrder(their, our) : mergeOrder(our, their);
    const before = new Map(rows.map((row) => [row.id, row.place]));
    const moved = next.map((track, place) => [track, place] as const);
    const changed = moved.filter(([track, place]) => before.get(track) !== place);
    if (changed.some(([track]) => !before.has(track))) await need(next.filter((track) => !before.has(track)));
    for (const part of partsOf(changed)) {
      await db
        .insert(playlistTracks)
        .values(part.map(([trackId, position]) => ({ playlistId: id, trackId, position })))
        .onConflictDoUpdate({
          target: [playlistTracks.playlistId, playlistTracks.trackId],
          set: { position: sql`excluded.position` },
        });
    }
    for (const [track] of changed) if (!before.has(track)) came.add(track);

    if (own) {
      const isTheirName = list.namedAt > own.namedAt || (follows && list.namedAt === own.namedAt);
      await db
        .update(playlists)
        .set({
          uid,
          title: isTheirName ? list.title : own.title,
          namedAt: Math.max(list.namedAt, own.namedAt),
          artworkUrl: own.artworkUrl ?? list.artworkUrl,
          updatedAt: Math.max(list.updatedAt, own.updatedAt),
        })
        .where(eq(playlists.id, id));
    }
    const coverAt = own?.coverAt ?? 0;
    return hasCover && (list.coverAt > coverAt || (!own?.ownCover && list.coverAt === coverAt));
  }

  async function mergeHistory() {
    const since = removed.get('history') ?? -1;
    const ours = new Set(
      (await db.select({ id: history.trackId, at: history.playedAt }).from(history)).map(
        ({ id, at }) => `${at} ${id}`,
      ),
    );
    const fresh = theirs.history.filter(
      ([id, at]) => at > since && songs.has(id) && !ours.has(`${at} ${id}`),
    );
    await need(fresh.map(([id]) => id));
    for (const part of partsOf(fresh)) {
      await db
        .insert(history)
        .values(
          part.map(([trackId, playedAt, listenedMs, kind]) => ({ trackId, playedAt, listenedMs, kind })),
        );
      await wait(0);
    }
  }

  async function mergeOpinions() {
    const ours = new Map((await db.select().from(opinions)).map((one) => [one.id, one]));
    for (const said of theirs.opinions) {
      const own = ours.get(said.id);
      if (said.saidAt <= (removed.get(`said:${said.id}`) ?? -1)) continue;
      if (own && (own.saidAt >= said.saidAt || (said.verdict === 'sought' && own.verdict !== 'sought')))
        continue;
      const { id, verdict, name, artworkUrl, saidAt } = said;
      const values = { id, verdict, name, artworkUrl, saidAt };
      await db.insert(opinions).values(values).onConflictDoUpdate({ target: opinions.id, set: values });
    }
  }
}

function partsOf<T>(items: readonly T[]): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < items.length; i += BATCH) parts.push(items.slice(i, i + BATCH));
  return parts;
}

/** The two devices agree on one name for a playlist, and what was taken out of it is still out. */
async function rename(from: string | null, to: string): Promise<void> {
  const start = `in:${from}:`;
  await db
    .update(removals)
    .set({ key: sql`${`in:${to}:`} || substr(${removals.key}, ${start.length + 1})` })
    .where(sql`substr(${removals.key}, 1, ${start.length}) = ${start}`);
}

// Pictures the user has given to playlists

export async function coverOf(uid: string): Promise<{ cover: string; coverAt: number } | null> {
  const [row] = await db
    .select({ cover: playlists.ownCover, coverAt: playlists.coverAt })
    .from(playlists)
    .where(eq(playlists.uid, uid));
  return row?.cover ? { cover: row.cover, coverAt: row.coverAt } : null;
}

/** Answers with the picture that is not needed any more. */
export async function takeCover(uid: string, cover: string, coverAt: number): Promise<string | null> {
  const [row] = await db.select({ cover: playlists.ownCover }).from(playlists).where(eq(playlists.uid, uid));
  // It has been deleted meanwhile.
  if (!row) return cover;
  await db.update(playlists).set({ ownCover: cover, coverAt }).where(eq(playlists.uid, uid));
  return row.cover;
}

// Downloaded songs

export interface SharedSong {
  track: Track;
  addedAt: number;
}

export async function sharedDownloads(me: string | null = null): Promise<SharedSong[]> {
  const rows = await db
    .select({ track: tracks, addedAt: downloads.addedAt })
    .from(downloads)
    .innerJoin(tracks, eq(tracks.id, downloads.trackId))
    .where(sharedBy(me))
    .orderBy(desc(downloads.addedAt));
  return rows.map(({ track, addedAt }) => ({ track: toTrack(track), addedAt }));
}

/** Files of the phone that go to other devices: those the user has liked or put into a playlist. */
export async function sharedFiles(me: string): Promise<(SharedSong & { own: string })[]> {
  const isOwn = and(isFile, not(hasCome));
  const liked = await db
    .select({ track: tracks, addedAt: likes.addedAt })
    .from(likes)
    .innerJoin(tracks, eq(tracks.id, likes.trackId))
    .where(isOwn);
  const listed = await db
    .select({ track: tracks, addedAt: min(playlists.createdAt) })
    .from(playlistTracks)
    .innerJoin(tracks, eq(tracks.id, playlistTracks.trackId))
    .innerJoin(playlists, eq(playlists.id, playlistTracks.playlistId))
    .where(isOwn)
    .groupBy(tracks.id);
  const all = new Map([...listed, ...liked].map((one) => [one.track.id, one]));
  return [...all.values()].map(({ track, addedAt }) => ({
    own: track.id,
    track: called(toTrack(track), outside(track.id, me)),
    addedAt: addedAt ?? 0,
  }));
}

/** The song has come from another device together with its file. */
export async function takeDownload(track: Track, addedAt: number): Promise<void> {
  await saveTracks([track]);
  await db.insert(downloads).values({ trackId: track.id, addedAt }).onConflictDoNothing();
}

export async function lyricsFor(ids: readonly string[], me: string | null = null): Promise<SharedLyrics[]> {
  const found: SharedLyrics[] = [];
  for (const part of idsOf(ids.flatMap((id) => atHome(id, me) ?? []))) {
    found.push(...(await db.select().from(lyrics).where(inArray(lyrics.trackId, part))));
  }
  return found.map((one) => ({ ...one, trackId: outside(one.trackId, me) }));
}

/** Words that are already here stay, unless there were none or nobody has checked them against the song. */
export async function takeLyrics(all: readonly SharedLyrics[]): Promise<void> {
  const ours = new Map((await lyricsFor(all.map(({ trackId }) => trackId))).map((one) => [one.trackId, one]));
  for (const one of all) {
    const own = ours.get(one.trackId);
    const isEmpty = !own || (!own.synced && !own.plain && !own.instrumental);
    const isBetter = one.isHeard && !own?.isHeard && !own?.shiftMs;
    if (!isEmpty && !isBetter) continue;
    await db.insert(lyrics).values(one).onConflictDoUpdate({ target: lyrics.trackId, set: one });
  }
}

/** Its file has not come after all. The user has not taken it out, so it may come later. */
export async function forgetTaken(trackId: string): Promise<void> {
  await db.delete(downloads).where(eq(downloads.trackId, trackId));
}
