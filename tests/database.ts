/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { drizzle } from 'drizzle-orm/sqlite-proxy';

const folder = new URL('../src/db/migrations/', import.meta.url);

export const migrations = readdirSync(folder)
  .filter((name) => name.endsWith('.sql'))
  .sort();

export function migrate(sqlite: DatabaseSync, names: readonly string[] = migrations): void {
  for (const name of names) {
    for (const statement of readFileSync(new URL(name, folder), 'utf8').split('--> statement-breakpoint')) {
      sqlite.exec(statement);
    }
  }
}

/** The real tables in memory, through the same drizzle queries as on the phone. */
export function openDatabase(): { sqlite: DatabaseSync; db: ReturnType<typeof drizzle> } {
  const sqlite = new DatabaseSync(':memory:');
  const db = drizzle(async (query, params, method) => {
    const statement = sqlite.prepare(query);
    if (method === 'run') {
      statement.run(...params);
      return { rows: [] };
    }
    statement.setReturnArrays(true);
    const rows = statement.all(...params) as unknown as unknown[][];
    return { rows: method === 'get' ? (rows[0] ?? []) : rows };
  });
  return { sqlite, db };
}
