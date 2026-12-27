import { useQuery } from '@tanstack/react-query';

import { tracksOfMix, type Mix } from '@/db/taste';
import { mixesQuery } from '@/services/home';

const NO_MIXES: Mix[] = [];

/** Undefined as long as they are not known. */
export function useMixes(): readonly Mix[] | undefined {
  const { data, isError } = useQuery(mixesQuery);
  return isError ? NO_MIXES : data;
}

export function useMixTracks(id: string) {
  return useQuery({ queryKey: ['library', 'mixes', id], queryFn: () => tracksOfMix(id) });
}
