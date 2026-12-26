import { queryClient } from '@/lib/queryClient';
import { providerOf } from '@/providers/registry';
import { ProviderError, type Collection, type CollectionRef } from '@/providers/types';

export function collectionKey(ref: CollectionRef) {
  return ['collection', ref.source, ref.kind, ref.sourceId] as const;
}

export async function loadCollection(ref: CollectionRef, signal?: AbortSignal): Promise<Collection> {
  const provider = providerOf(ref.source);
  if (!provider.getCollection) {
    throw new ProviderError('unsupported', ref.source, 'This service has no playlists');
  }
  return provider.getCollection(ref, signal);
}

/** The same for whoever is not on its screen: what is loaded once is not loaded again. */
export function fetchCollection(ref: CollectionRef): Promise<Collection> {
  return queryClient.fetchQuery({
    queryKey: collectionKey(ref),
    queryFn: ({ signal }) => loadCollection(ref, signal),
  });
}

/** Puts a collection that is already loaded where its screen will look for it. */
export function rememberCollection(collection: Collection): void {
  queryClient.setQueryData(collectionKey(collection), collection);
}
