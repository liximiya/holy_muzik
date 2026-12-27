import type { CollectionSummary } from '@/providers/types';
import { readJson, writeJson } from '@/store/storage';

import { fetchCollection } from './collections';

const WEEK = 7 * 24 * 60 * 60_000;

/** The songs of the day in the user's country: the service sees where the request comes from. */
export const LOCAL_CHART: CollectionSummary = {
  source: 'yandex',
  kind: 'chart',
  sourceId: 'world',
  title: 'Яндекс Чарт',
};

/** Playlists that services keep at the same address for years. */
export const PERMANENT: readonly CollectionSummary[] = [
  {
    source: 'spotify',
    kind: 'playlist',
    sourceId: '37i9dQZF1DXcBWIGoYBM5M',
    title: "Today's Top Hits",
    subtitle: 'Spotify',
  },
];

interface SavedCover {
  url: string;
  savedAt: number;
}

/** The cover comes only together with the songs, so it is looked up once a week and kept. */
export async function loadCover(chart: CollectionSummary): Promise<string | null> {
  const key = `showcase.cover.${chart.source}`;
  const saved = readJson<SavedCover>(key);
  if (saved && Date.now() - saved.savedAt < WEEK) return saved.url;
  try {
    const { artworkUrl, tracks } = await fetchCollection(chart);
    const url = artworkUrl ?? tracks[0]?.artworkUrl;
    if (url) writeJson(key, { url, savedAt: Date.now() } satisfies SavedCover);
    return url ?? null;
  } catch {
    return saved?.url ?? null;
  }
}
