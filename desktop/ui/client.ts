import { drizzle } from 'drizzle-orm/sqlite-proxy';

import migrations from '@/db/migrations/migrations';
import * as schema from '@/db/schema';

import { holy } from './bridge';

/** The tables lie with the window: a page has no files of its own. */
export const db = drizzle(
  async (query, params, method) => ({ rows: await holy.ask<unknown[]>('db:query', query, params, method) }),
  { schema },
);

let ready: Promise<void> | null = null;

/** Creates or updates the tables. Safe to call many times. */
export function prepareDatabase(): Promise<void> {
  const steps = migrations.journal.entries.map(({ idx, tag }) => ({
    tag,
    sql: (migrations.migrations as Record<string, string>)[`m${String(idx).padStart(4, '0')}`],
  }));
  ready ??= holy.ask<void>('db:migrate', steps);
  return ready;
}
