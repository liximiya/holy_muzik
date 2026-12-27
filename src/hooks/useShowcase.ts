import { useQueries, useQuery } from '@tanstack/react-query';

import { useT } from '@/i18n';
import { deezer } from '@/providers/registry';
import type { CollectionSummary } from '@/providers/types';
import { playlistsOfDay } from '@/services/moods';
import { loadCover, PERMANENT } from '@/services/showcase';
import { today } from '@/services/taste/calendar';
import { useGenres } from '@/services/taste/genres';
import { useSettings } from '@/store/settings';

const STALE = 6 * 60 * 60_000;
/** The shelf is made of so many genres of the user. */
const GENRES = 3;

/** The shelf of playlists on the home page: in the user's genres, and until they are known, what everybody listens to. */
export function useShowcase(): readonly CollectionSummary[] {
  const t = useT();
  const genres = useGenres((state) => state.genres).slice(0, GENRES);
  const isOn = useSettings(({ disabledSources }) => !disabledSources.includes('yandex'));
  const isKnown = isOn && genres.length > 0;
  const { data: own, isFetched } = useQuery({
    queryKey: ['showcase', 'own', today(), ...genres],
    queryFn: () => playlistsOfDay(genres),
    enabled: isKnown,
    staleTime: STALE,
  });
  const hasOwn = isKnown && own !== undefined && own.length > 0;
  const charts = useCharts(!isKnown || (isFetched && !hasOwn));
  if (hasOwn) return own.map(({ genre, ...item }) => ({ ...item, subtitle: t(`mood.${genre}`) }));
  return charts;
}

/** No accounts, one small request. */
function useCharts(isEnabled: boolean): readonly CollectionSummary[] {
  const { data: playlists } = useQuery({
    queryKey: ['showcase'],
    queryFn: ({ signal }) => deezer.getChartPlaylists(signal),
    enabled: isEnabled,
    staleTime: STALE,
  });
  const covers = useQueries({
    queries: PERMANENT.map((chart) => ({
      queryKey: ['showcase', chart.source],
      queryFn: () => loadCover(chart),
      staleTime: STALE,
      // After the shelf itself: what is on the screen comes first.
      enabled: isEnabled && playlists !== undefined,
    })),
  });
  if (!playlists) return [];
  return [
    ...PERMANENT.map((chart, index) => ({ ...chart, artworkUrl: covers[index]?.data ?? undefined })),
    ...playlists.map((item) => ({ ...item, subtitle: 'Deezer' })),
  ];
}
