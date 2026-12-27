import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { isAbortError } from '@/lib/http';
import { queryClient } from '@/lib/queryClient';
import { blendCollections } from '@/providers/collections';
import { isNamedLike } from '@/providers/matching';
import { deezer, providerOf, SEARCHABLE, yandex, youtube } from '@/providers/registry';
import type { CollectionKind, CollectionSummary, MergedTrack, SourceId, Track } from '@/providers/types';
import { isSourceEnabled } from '@/store/settings';

import { resolver } from './player/resolver';
import { closenessTo, portraitQuery } from './taste/portrait';

/** The value after the user has stopped typing for a moment. */
export function useSettled<T>(value: T, delayMs = 320): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

interface TrackSearch {
  key: string;
  tracks: MergedTrack[];
  /** The query is not a name but a line from these songs. */
  isByLyrics: boolean;
  isLoading: boolean;
  /** Why there is nothing to show at all. */
  error: unknown;
}

const EMPTY: TrackSearch = {
  key: '',
  tracks: [],
  isByLyrics: false,
  isLoading: false,
  error: null,
};
/** The latest answers, so that returning to a query shows them at once. */
const remembered = new Map<string, TrackSearch>();
const REMEMBER = 20;

/** The home page has already looked up whom the user listens to. */
function closeness({ artist }: Track): number {
  const portrait = queryClient.getQueryData(portraitQuery.queryKey);
  return portrait ? closenessTo(portrait, artist) : 1;
}

/** Songs from every service at once. Rows appear as soon as the fastest one answers. */
export function useTrackSearch(query: string, source: SourceId | null): TrackSearch & { retry: () => void } {
  const key = query.length < 2 ? '' : `${source ?? 'all'}|${query.toLowerCase()}`;
  const [state, setState] = useState<TrackSearch>(EMPTY);
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setState(EMPTY);
    setAttempt(attempt + 1);
  };

  useEffect(() => {
    if (!key || remembered.has(key)) return;
    const controller = new AbortController();
    const show = (answer: Omit<TrackSearch, 'key' | 'error'>) => {
      const state = { ...answer, key, error: null };
      if (!controller.signal.aborted) setState(state);
      return state;
    };
    resolver
      .search(
        query,
        source ? [source] : SEARCHABLE,
        (tracks, isByLyrics) => show({ tracks, isByLyrics, isLoading: true }),
        { signal: controller.signal, closeness },
      )
      .then((answer) => {
        const state = show({ ...answer, isLoading: false });
        if (controller.signal.aborted || state.tracks.length === 0) return;
        remembered.set(key, state);
        const oldest = remembered.keys().next().value;
        if (remembered.size > REMEMBER && oldest !== undefined) remembered.delete(oldest);
      })
      .catch((error: unknown) => {
        if (!isAbortError(error) && !controller.signal.aborted) setState({ ...EMPTY, key, error });
      });
    return () => controller.abort();
    // `key` already contains the query and the source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  if (!key) return { ...EMPTY, retry };
  if (state.key === key) return { ...state, retry };
  // Until the first answer comes, the state still belongs to the previous query.
  return { ...(remembered.get(key) ?? { ...EMPTY, key, isLoading: true }), retry };
}

/** Services that can look for albums and playlists without an account. */
const CATALOGS = [yandex, deezer, youtube, providerOf('soundcloud')];
/** Artists only from those who can fill a whole page about them. */
const ARTIST_CATALOGS = [yandex, deezer];

/** Albums, artists or playlists of all the services. */
export function useCollectionSearch(kind: CollectionKind, query: string, isEnabled: boolean) {
  return useQuery({
    queryKey: ['search', kind, query.toLowerCase()],
    enabled: isEnabled && query.length >= 2,
    queryFn: async ({ signal }) => {
      const answers = await Promise.allSettled(
        (kind === 'artist' ? ARTIST_CATALOGS : CATALOGS)
          .filter((provider) => isSourceEnabled(provider.id) && provider.searchCollections)
          .map((provider) => provider.searchCollections?.(kind, query, { limit: 12, signal }) ?? []),
      );
      const lists = answers.flatMap((answer) => (answer.status === 'fulfilled' ? [answer.value] : []));
      const failure = answers.find((answer) => answer.status === 'rejected');
      if (lists.length === 0 && failure) throw failure.reason;
      return blendCollections(query, lists);
    },
  });
}

/** The artist the query is about. For «лирика» that is nobody: people want the song. */
export function useBestArtist(query: string, isEnabled: boolean): CollectionSummary | undefined {
  const { data } = useQuery({
    queryKey: ['search', 'bestArtist', query.toLowerCase()],
    enabled: isEnabled && query.length >= 2,
    queryFn: async ({ signal }) => {
      try {
        if (isSourceEnabled('yandex')) return (await yandex.findArtist(query, signal)) ?? null;
      } catch (error) {
        if (isAbortError(error)) throw error;
      }
      const found = await deezer.searchCollections('artist', query, { limit: 3, signal });
      return found.find(({ title }) => isNamedLike(query, title)) ?? null;
    },
  });
  return data ?? undefined;
}
