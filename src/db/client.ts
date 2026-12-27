import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { openDatabaseSync } from 'expo-sqlite';

import migrations from './migrations/migrations';
import * as schema from './schema';

const sqlite = openDatabaseSync('holy.db');
// Readers do not wait for writers; one fsync less per write. Important on slow storage.
sqlite.execSync('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
// The journal goes to the backup of the phone too, and there is little room (see `holy_backup_rules.xml`).
sqlite.execSync('PRAGMA journal_size_limit = 1000000;');

export const db = drizzle(sqlite, { schema });

let ready: Promise<void> | null = null;

/** Creates or updates the tables. Safe to call many times. */
export function prepareDatabase(): Promise<void> {
  ready ??= migrate(db, migrations);
  return ready;
}
