import { saveAdvice, savedAdvice, type OwnSong } from '@/db/taste';
import { draw } from '@/lib/random';

import type { Circle, Found } from './engine';

/** What the stream plays from. It is filled once a day, so that the music begins at once. */
export interface Pool {
  circles: { weight: number; own: OwnSong[]; found: Found[] }[];
  /** The circle of everybody who is near, by the key of the name. */
  places: Record<string, number>;
}

const OWN = 50;
const FOUND = 100;

export function poolOf(
  circles: readonly Circle[],
  places: ReadonlyMap<string, number>,
  songs: { own: readonly (readonly OwnSong[])[]; found: readonly Found[] },
  random: () => number,
): Pool {
  return {
    circles: circles.map(({ weight }, circle) => ({
      weight,
      // Every day other ones of all the user's songs have their turn.
      own: draw(songs.own[circle] ?? [], OWN, ({ care }) => care ** 1.3, random),
      found: songs.found.filter((one) => one.circle === circle).slice(0, FOUND),
    })),
    places: Object.fromEntries(places),
  };
}

const ID = 'pool';
let kept: Pool | null = null;

export async function savePool(pool: Pool | null): Promise<void> {
  kept = pool;
  await saveAdvice(ID, pool);
}

export async function loadPool(): Promise<Pool | null> {
  kept ??= await savedAdvice<Pool>(ID, 0);
  return kept;
}
