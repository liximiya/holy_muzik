import { QueryClient } from '@tanstack/react-query';

import { ProviderError } from '@/providers/types';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000,
      gcTime: 10 * 60_000,
      // Only a lost connection is worth another try: the providers handle the rest themselves.
      retry: (count, error) => count < 2 && error instanceof ProviderError && error.code === 'network',
      refetchOnWindowFocus: false,
    },
  },
});

export type LibraryPart = 'likes' | 'playlists' | 'history' | 'downloads' | 'mixes';

const watchers = new Set<(part: LibraryPart) => void>();

/** Lists read from the database are cached; call this after changing it. */
export function refreshLibrary(part: LibraryPart): void {
  void queryClient.invalidateQueries({ queryKey: ['library', part] });
  watchers.forEach((watch) => watch(part));
}

/** For what is not a screen but still depends on the library. */
export function watchLibrary(watch: (part: LibraryPart) => void): () => void {
  watchers.add(watch);
  return () => void watchers.delete(watch);
}
