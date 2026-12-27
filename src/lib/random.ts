/** The same items in another order. */
export function shuffled<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j] as T, result[i] as T];
  }
  return result;
}

/** Takes some of the items; the first ones come up more often. */
export function pick<T>(items: readonly T[], count: number): T[] {
  const rest = [...items];
  return Array.from({ length: Math.min(count, rest.length) }, () => {
    const place = Math.floor(Math.random() ** 1.6 * rest.length);
    return rest.splice(place, 1)[0] as T;
  });
}

/** Takes one of each list in turn: a, b, c, a, b, c… */
export function inTurn<T>(...lists: readonly (readonly T[])[]): T[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  return Array.from({ length: longest }, (_, place) => lists.flatMap((list) => list[place] ?? [])).flat();
}

/** Chance that comes out the same for the same words: a playlist of the day does not change during it. */
export function luckOf(words: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < words.length; i++) state = Math.imul(state ^ words.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Takes some of the items: what weighs more comes up more often, and nothing comes up twice. */
export function draw<T>(
  items: readonly T[],
  count: number,
  weightOf: (item: T) => number,
  random: () => number,
): T[] {
  return items
    .map((item) => ({ item, weight: weightOf(item) }))
    .filter(({ weight }) => weight > 0)
    .map(({ item, weight }) => ({ item, luck: random() ** (1 / weight) }))
    .sort((a, b) => b.luck - a.luck)
    .slice(0, count)
    .map(({ item }) => item);
}
