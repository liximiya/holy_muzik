import { createContext } from 'react';

import type { Aura } from './aura';

/** A page: the living colour it lies on, and the curtains that show this colour once more. */
export interface Target {
  aura: Aura | null;
  curtains: Set<() => void>;
}

export const TargetContext = createContext<Target | null>(null);
