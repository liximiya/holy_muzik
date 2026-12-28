import { inArray, sql } from 'drizzle-orm';

import { db } from './client';
import { removals } from './schema';

const BATCH = 400;

/** Remembers that the user has taken these things out: another device must not bring them back. */
export async function noteRemovals(keys: readonly string[], now = Date.now()): Promise<void> {
  for (let i = 0; i < keys.length; i += BATCH) {
    await db
      .insert(removals)
      .values(keys.slice(i, i + BATCH).map((key) => ({ key, removedAt: now })))
      .onConflictDoUpdate({ target: removals.key, set: { removedAt: sql`excluded.removed_at` } });
  }
}

/** The user wants them again. */
export async function forgetRemovals(keys: readonly string[]): Promise<void> {
  for (let i = 0; i < keys.length; i += BATCH) {
    await db.delete(removals).where(inArray(removals.key, keys.slice(i, i + BATCH)));
  }
}

export async function allRemovals(): Promise<ReadonlyMap<string, number>> {
  const rows = await db.select().from(removals);
  return new Map(rows.map(({ key, removedAt }) => [key, removedAt]));
}
