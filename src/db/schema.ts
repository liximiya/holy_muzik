import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import type { CollectionKind, SourceId } from '@/providers/types';

/** Every track the user has touched: liked, played, saved to a playlist or downloaded. */
export const tracks = sqliteTable('tracks', {
  id: text('id').primaryKey(),
  source: text('source').$type<SourceId>().notNull(),
  sourceId: text('source_id').notNull(),
  title: text('title').notNull(),
  artist: text('artist').notNull(),
  album: text('album'),
  durationMs: integer('duration_ms').notNull().default(0),
  artworkUrl: text('artwork_url'),
  explicit: integer('explicit', { mode: 'boolean' }),
});

export const likes = sqliteTable(
  'likes',
  {
    trackId: text('track_id')
      .primaryKey()
      .references(() => tracks.id),
    addedAt: integer('added_at').notNull(),
  },
  (table) => [index('likes_by_date').on(table.addedAt)],
);

export const playlists = sqliteTable('playlists', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  /** The cover it had in the service it comes from. */
  artworkUrl: text('artwork_url'),
  /** A picture the user has chosen: a file of the app. */
  ownCover: text('own_cover'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  /** Where the playlist was imported from. */
  source: text('source').$type<SourceId>(),
  sourceKind: text('source_kind').$type<CollectionKind>(),
  sourceId: text('source_id'),
  /** The same on all devices of the user, unlike `id`. */
  uid: text('uid'),
  /** When the user gave it this name and this picture: of two devices the later one is right. */
  namedAt: integer('named_at').notNull().default(0),
  coverAt: integer('cover_at').notNull().default(0),
});

export const playlistTracks = sqliteTable(
  'playlist_tracks',
  {
    playlistId: integer('playlist_id')
      .notNull()
      .references(() => playlists.id, { onDelete: 'cascade' }),
    trackId: text('track_id')
      .notNull()
      .references(() => tracks.id),
    position: integer('position').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.playlistId, table.trackId] }),
    index('playlist_order').on(table.playlistId, table.position),
  ],
);

/**
 * How a song came to be heard: the user put it on, or the app offered it (the stream, similar
 * songs) and it was heard or switched off at once. Only the first tells about the user's taste;
 * otherwise the app would learn from its own advice and drift away.
 */
export type ListeningKind = 'chosen' | 'offered' | 'skipped';

/** One row per listening. */
export const history = sqliteTable(
  'history',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    trackId: text('track_id')
      .notNull()
      .references(() => tracks.id),
    playedAt: integer('played_at').notNull(),
    listenedMs: integer('listened_ms').notNull(),
    kind: text('kind').$type<ListeningKind>().notNull().default('chosen'),
  },
  (table) => [index('history_by_date').on(table.playedAt)],
);

/** Which recording was found for a track of a catalog-only service (Spotify, Deezer…). */
export const matches = sqliteTable('matches', {
  trackId: text('track_id').primaryKey(),
  match: text('match').notNull(),
  score: real('score').notNull(),
});

/** Lyrics seen once are available offline. `synced` and `plain` are both null if there are none. */
export const lyrics = sqliteTable('lyrics', {
  trackId: text('track_id').primaryKey(),
  synced: text('synced'),
  plain: text('plain'),
  instrumental: integer('instrumental', { mode: 'boolean' }).notNull(),
  checkedAt: integer('checked_at').notNull(),
  /** How long the sound was for which they were chosen. Null if nobody has looked at it. */
  soundMs: integer('sound_ms'),
  /** The user has moved the words by hand: they come later by so much. */
  shiftMs: integer('shift_ms').notNull().default(0),
  /** The app has listened to the song and knows that the words are in their place. */
  isHeard: integer('is_heard', { mode: 'boolean' }).notNull().default(false),
});

/** What was asked to be downloaded. Progress and files belong to the native player. */
export const downloads = sqliteTable('downloads', {
  trackId: text('track_id')
    .primaryKey()
    .references(() => tracks.id),
  addedAt: integer('added_at').notNull(),
});

/**
 * What the user has said outright: an artist to hear more of, an artist or a song never to be
 * offered again. `id` is `artist:` with the key of the name, or `song:` with the id of the song.
 */
export const opinions = sqliteTable('opinions', {
  id: text('id').primaryKey(),
  verdict: text('verdict').$type<Verdict>().notNull(),
  /** Whom or what it is about, as it was written there. */
  name: text('name').notNull(),
  artworkUrl: text('artwork_url'),
  saidAt: integer('said_at').notNull(),
});

/** `sought`: an artist found in the search and opened. The weakest of the three. */
export type Verdict = 'more' | 'sought' | 'never';

/** What the user has changed about the songs of the phone. The files themselves stay as they were. */
export const phoneSongs = sqliteTable('phone_songs', {
  trackId: text('track_id').primaryKey(),
  title: text('title'),
  artist: text('artist'),
  /** A picture the user has chosen: a file of the app. */
  ownCover: text('own_cover'),
  /** Taken out of the app. */
  isHidden: integer('is_hidden', { mode: 'boolean' }).notNull().default(false),
});

/** Playlists the app has put together for the user: ready at once, without a connection as well. */
export const mixes = sqliteTable('mixes', {
  id: text('id').primaryKey(),
  madeAt: integer('made_at').notNull(),
  /** The artists it has grown out of, as JSON. */
  names: text('names').notNull(),
  artworkUrl: text('artwork_url'),
  /** Its songs, as JSON. */
  tracks: text('tracks').notNull(),
});

/** Who is like whom and what is listened to together, as services have answered. */
export const advice = sqliteTable('advice', {
  id: text('id').primaryKey(),
  askedAt: integer('asked_at').notNull(),
  /** JSON. */
  answer: text('answer').notNull(),
});

/**
 * What the user has taken out, so that it does not come back from another device: `like:<song>`,
 * `down:<song>`, `list:<playlist>`, `in:<playlist>:<song>`, `said:<opinion>` or `history`.
 */
export const removals = sqliteTable('removals', {
  key: text('key').primaryKey(),
  removedAt: integer('removed_at').notNull(),
});
