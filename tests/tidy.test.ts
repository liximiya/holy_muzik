import { beforeEach, expect, it, vi } from 'vitest';

import { forgetLyrics } from '@/db/library';

import { migrate, openDatabase } from './database';

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('@/db/client', () => ({
  get db() {
    return state.db;
  },
}));

const OLD = 100;
const NEW = 1000;
let sqlite: ReturnType<typeof openDatabase>['sqlite'];

beforeEach(() => {
  const opened = openDatabase();
  sqlite = opened.sqlite;
  state.db = opened.db;
  migrate(sqlite);
});

/** A song with words that were found at that time. */
function song(id: string, checkedAt = OLD, shiftMs = 0): void {
  sqlite.exec(`
    insert into tracks (id, source, source_id, title, artist, duration_ms) values ('${id}', 'youtube', '${id}', '', '', 1);
    insert into lyrics (track_id, instrumental, checked_at, shift_ms) values ('${id}', 0, ${checkedAt}, ${shiftMs});`);
}

it('forgets words of songs that are in no list and have not been played for long', async () => {
  for (const id of ['liked', 'listed', 'downloaded', 'played', 'forgotten', 'never played']) song(id);
  song('new', NEW);
  song('moved by hand', OLD, 300);
  sqlite.exec(`
    insert into likes (track_id, added_at) values ('liked', 1);
    insert into playlists (id, title, created_at, updated_at) values (1, '', 1, 1);
    insert into playlist_tracks (playlist_id, track_id, position) values (1, 'listed', 0);
    insert into downloads (track_id, added_at) values ('downloaded', 1);
    insert into history (track_id, played_at, listened_ms) values ('played', ${OLD}, 1), ('played', ${NEW}, 1);
    insert into history (track_id, played_at, listened_ms) values ('forgotten', ${OLD}, 1);`);
  await forgetLyrics(500);
  const left = sqlite.prepare('select track_id from lyrics order by track_id').all();
  expect(left.map((row) => row.track_id)).toEqual([
    'downloaded',
    'liked',
    'listed',
    'moved by hand',
    'new',
    'played',
  ]);
});
