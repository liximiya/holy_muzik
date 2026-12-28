/**
 * All of `base` in its order, and what only `other` has. Every such item stands after the one it
 * follows in `other`, so an album added there stays together here as well.
 */
export function mergeOrder(base: readonly string[], other: readonly string[]): string[] {
  const known = new Set(base);
  const first: string[] = [];
  const after = new Map<string, string[]>();
  let group = first;
  for (const item of other) {
    if (known.has(item)) {
      group = after.get(item) ?? [];
      after.set(item, group);
    } else {
      group.push(item);
    }
  }
  return [...first, ...base.flatMap((item) => [item, ...(after.get(item) ?? [])])];
}
