import { useQuery } from '@tanstack/react-query';
import HolyPlayer from 'holy-player';

import { artworkAt } from '@/lib/artwork';

/** Colours of a cover that is not playing: for the page of an artist or an album. */
export function useTint(url: string | null | undefined) {
  const small = artworkAt(url ?? undefined, 120);
  const { data } = useQuery({
    queryKey: ['look', small],
    queryFn: () => HolyPlayer.analyseArtwork(small ?? ''),
    enabled: small !== undefined,
    staleTime: Infinity,
    retry: false,
  });
  return data;
}
