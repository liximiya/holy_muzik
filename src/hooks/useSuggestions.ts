import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { queryClient } from '@/lib/queryClient';
import type { Track } from '@/providers/types';
import { isRefusedBy, refusals } from '@/services/taste/portrait';
import { songsFor } from '@/services/taste/suggest';

const SHOWN = 6;
/** With fewer songs in store than this it is time to find out more about the list. */
const STORE = SHOWN * 2;

/** Songs that would go well with a playlist, a few at a time. */
export function useSuggestions(playlistId: number, tracks: readonly Track[] | undefined) {
  const [round, setRound] = useState(0);
  const [passed, setPassed] = useState<ReadonlySet<string>>(new Set());
  const keyOf = (number: number) => ['suggestions', playlistId, number] as const;
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: keyOf(round),
    enabled: tracks !== undefined,
    staleTime: Infinity,
    placeholderData: (before: Track[] | undefined) => before,
    queryFn: async () => {
      // What has been found before keeps its place, or songs would change under the finger.
      const before = queryClient.getQueryData<Track[]>(keyOf(round - 1)) ?? [];
      const known = new Set(before.map(({ id }) => id));
      const found = await songsFor(tracks ?? [], round, before);
      return [...before, ...found.filter(({ id }) => !known.has(id))];
    },
  });
  const { data: never } = useQuery({ queryKey: ['library', 'mixes', 'refusals'], queryFn: refusals });
  const left = useMemo(() => {
    const inList = new Set(tracks?.map(({ id }) => id));
    const isRefused = isRefusedBy(never ?? new Set());
    return (data ?? []).filter(
      (track) => !inList.has(track.id) && !passed.has(track.id) && !isRefused(track),
    );
  }, [data, tracks, passed, never]);
  const songs = useMemo(() => left.slice(0, SHOWN), [left]);

  const pass = (gone: readonly Track[]) => {
    setPassed(new Set([...passed, ...gone.map(({ id }) => id)]));
    if (left.length - gone.length < STORE && !isFetching) setRound(round + 1);
  };
  return {
    songs,
    error,
    isLoading: isFetching && songs.length === 0,
    /** Shows other ones. */
    renew: () => (error ? void refetch() : pass(songs)),
    /** This one has been taken into the list, or is not wanted there. */
    drop: (track: Track) => pass([track]),
  };
}
