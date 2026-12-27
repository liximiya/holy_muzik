import { startTransition, useEffect, useState } from 'react';

import { whenFree } from '@/lib/whenFree';

/**
 * Heavy things that need not all be there at the same moment: so many of them `atOnce`, and the others one
 * by one. Tells whether it is the turn of this one already.
 */
export function useInTurn(keys: readonly string[], atOnce = 0): (key: string) => boolean {
  const [made, setMade] = useState<ReadonlySet<string>>(() => new Set());
  const first = keys.slice(0, atOnce);
  const next = keys.find((key) => !made.has(key) && !first.includes(key));
  useEffect(() => {
    if (next === undefined) return;
    return whenFree(() => startTransition(() => setMade((before) => new Set([...before, next]))));
  }, [next]);
  return (key) => made.has(key) || first.includes(key);
}
