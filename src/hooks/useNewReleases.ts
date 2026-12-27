import { keepPreviousData, useQuery } from '@tanstack/react-query';

import type { Release } from '@/providers/types';
import { latestOf } from '@/services/taste/advice';

import { useFavourites } from './useFavourites';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** Albums that came out within this time are news. */
const FRESH_MS = 120 * DAY;
const ARTISTS = 12;
const SHOWN = 16;

/** Fresh albums and singles of the artists the user listens to most. */
export function useNewReleases(): readonly Release[] {
  // In another order they are still the same artists.
  const names = (useFavourites() ?? []).slice(0, ARTISTS).sort();
  const { data } = useQuery({
    queryKey: ['newReleases', ...names],
    enabled: names.length > 0,
    staleTime: 6 * HOUR,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const lists = await Promise.allSettled(names.map(latestOf));
      const [first] = lists;
      if (first?.status === 'rejected' && lists.every(({ status }) => status === 'rejected')) {
        throw first.reason;
      }
      const now = Date.now();
      const [since, today] = [now - FRESH_MS, now + DAY].map((time) =>
        new Date(time).toISOString().slice(0, 10),
      );
      const fresh = lists
        .flatMap((one) => (one.status === 'fulfilled' ? one.value.slice(0, 3) : []))
        .filter(({ date }) => date >= (since ?? '') && date <= (today ?? ''))
        .sort((a, b) => b.date.localeCompare(a.date));
      return [...new Map(fresh.map((release) => [release.sourceId, release])).values()].slice(0, SHOWN);
    },
  });
  return data ?? [];
}
