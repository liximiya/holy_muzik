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
});

/** What was asked to be downloaded. Progress and files belong to the native player. */
export const downloads = sqliteTable('downloads', {
  trackId: text('track_id')
    .primaryKey()
    .references(() => tracks.id),
  addedAt: integer('added_at').notNull(),
});
