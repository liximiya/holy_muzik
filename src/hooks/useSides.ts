import { createContext, use } from 'react';

interface Sides {
  left: number;
  right: number;
}

export const NO_SIDES: Sides = { left: 0, right: 0 };

/** Given by a `Screen` with `toEdges`: how much its page leaves free at the sides. */
export const SidesContext = createContext(NO_SIDES);

/**
 * For a row of covers and for a large photo: they go beyond the page to the very edges of the
 * screen, under the glass that stands there, instead of being cut off beside it.
 */
export function useSides(): Sides {
  return use(SidesContext);
}
