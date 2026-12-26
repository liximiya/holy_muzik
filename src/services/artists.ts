import { queryOptions, useQuery } from '@tanstack/react-query';

import { favouriteArtists } from '@/db/library';
import { cache } from '@/lib/cache';
import { artistKey, isNamedLike } from '@/providers/matching';
import { deezer, providerOf, yandex } from '@/providers/registry';
import {
  ProviderError,
  type ArtistProfile,
  type CollectionRef,
  type CollectionSummary,
  type Release,
} from '@/providers/types';
import { isSourceEnabled } from '@/store/settings';

const HOUR = 60 * 60_000;
const MONTH = 30 * 24 * HOUR;
/** Albums that came out within this time are news. */
const FRESH_MS = 120 * 24 * HOUR;

type Found = Pick<CollectionSummary, 'source' | 'sourceId' | 'title' | 'artworkUrl'>;

/** Where the page of an artist is. Yandex knows more about each, Deezer knows the rest of the world. */
async function findArtist(name: string, signal?: AbortSignal): Promise<Found | null> {
  const key = `artist.${artistKey(name)}`;
  const saved = cache.get(key);
  if (saved) return JSON.parse(saved) as Found;
  // «Miyagi & Эндшпиль» are one artist, «Lady Gaga & Bruno Mars» are two.
  const names = [...new Set([name, name.split(/\s+(?:&|\+|и|and)\s+/i)[0] ?? name])];
  let failure: unknown;
  for (const wanted of names) {
    for (const provider of [yandex, deezer]) {
      if (!isSourceEnabled(provider.id)) continue;
      try {
        const found = await provider.searchCollections('artist', wanted, { limit: 5, signal });
        const exact = found.find(({ title }) => isNamedLike(wanted, title));
        if (!exact) continue;
        const { source, sourceId, title, artworkUrl } = exact;
        const artist = { source, sourceId, title, artworkUrl };
        cache.set(key, JSON.stringify(artist), MONTH);
        return artist;
      } catch (error) {
        if (signal?.aborted) throw error;
        failure = error;
      }
    }
  }
  if (failure) throw failure;
  return null;
}

export interface ArtistAddress {
  name: string;
  /** Present when the artist was chosen from a list, not guessed by name. */
  ref?: Pick<CollectionRef, 'source' | 'sourceId'>;
}

async function loadArtist({ name, ref }: ArtistAddress, signal?: AbortSignal): Promise<ArtistProfile> {
  const own = ref && providerOf(ref.source).getArtist ? ref : null;
  const place = own ?? (await findArtist(name, signal));
  const provider = place && providerOf(place.source);
  if (!place || !provider?.getArtist) throw new ProviderError('not_found', 'app', `No page for ${name}`);
  return provider.getArtist(place.sourceId, signal);
}

export function artistQuery(address: ArtistAddress) {
  return queryOptions({
    queryKey: ['artist', address.ref?.source ?? '', address.ref?.sourceId ?? artistKey(address.name)],
    queryFn: ({ signal }) => loadArtist(address, signal),
    staleTime: 6 * HOUR,
  });
}

/** A photo for a name; asked for once a month, and only for the names on the screen. */
export function useArtistPhoto(name: string): string | undefined {
  const { data } = useQuery({
    queryKey: ['artistPhoto', artistKey(name)],
    queryFn: ({ signal }) => findArtist(name, signal),
    staleTime: Infinity,
    retry: 1,
  });
  return data?.artworkUrl;
}

/** Fresh albums and singles of the artists the user listens to most. */
export function useNewReleases(): readonly Release[] {
  const { data } = useQuery({
    queryKey: ['newReleases'],
    staleTime: 6 * HOUR,
    queryFn: async ({ signal }) => {
      const names = (await favouriteArtists(10)).map(({ name }) => name);
      const pages = await Promise.allSettled(
        names.map(async (name) => {
          const place = await findArtist(name, signal);
          const provider = place && providerOf(place.source);
          return place && provider?.getArtist
            ? (await provider.getArtist(place.sourceId, signal)).releases
            : [];
        }),
      );
      const since = new Date(Date.now() - FRESH_MS).toISOString().slice(0, 10);
      const fresh = pages
        .flatMap((page) => (page.status === 'fulfilled' ? page.value.slice(0, 3) : []))
        .filter(({ date }) => date >= since)
        .sort((a, b) => b.date.localeCompare(a.date));
      return [...new Map(fresh.map((release) => [release.sourceId, release])).values()].slice(0, 16);
    },
  });
  return data ?? [];
}
