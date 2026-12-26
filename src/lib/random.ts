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
