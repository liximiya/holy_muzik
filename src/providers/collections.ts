import { artistKey, isNamedLike, normalize } from './matching';
import type { CollectionSummary } from './types';

/** Services write «Daft Punk · 2013» under an album. */
const makerOf = ({ subtitle = '' }: CollectionSummary) => subtitle.split(' · ')[0] ?? '';

function keyOf(item: CollectionSummary): string {
  if (item.kind === 'artist') return artistKey(item.title);
  const key = `${normalize(item.title)}|${artistKey(makerOf(item))}`;
  // An album is the same everywhere, while playlists of one name are made by different people.
  return item.kind === 'album' ? key : `${key}|${item.source}`;
}

/**
 * Albums, artists or playlists of several services in one list without repeats. What many of
 * them put near the top goes first. If the query is a name of an artist, their own albums
 * stand above those that are only called so.
 */
export function blendCollections(
  query: string,
  lists: readonly (readonly CollectionSummary[])[],
): CollectionSummary[] {
  const found = new Map<string, { item: CollectionSummary; score: number }>();
  for (const list of lists) {
    const counted = new Set<string>();
    list.forEach((item, place) => {
      const key = keyOf(item);
      if (counted.has(key)) return;
      counted.add(key);
      const known = found.get(key);
      const score = (known?.score ?? 0) + 1 / (place + 3);
      found.set(key, { item: known?.item ?? item, score });
    });
  }
  const items = [...found.values()].sort((a, b) => b.score - a.score).map(({ item }) => item);
  const isMeant = (item: CollectionSummary) =>
    isNamedLike(query, item.kind === 'artist' ? item.title : makerOf(item));
  return [...items.filter(isMeant), ...items.filter((item) => !isMeant(item))];
}
