import { addToPlaylist, createPlaylist, likedTracks, savedPlaylistId } from '@/db/library';
import { request, MOBILE_USER_AGENT } from '@/lib/http';
import { refreshLibrary } from '@/lib/queryClient';
import { providerOf } from '@/providers/registry';
import {
  ProviderError,
  type CollectionRef,
  type FavouritesOptions,
  type SourceId,
  type Track,
} from '@/providers/types';
import { missingIn } from '@/services/playlists';
import { changeLikes } from '@/store/likes';

import { findUrl, isShortLink } from './links';

/** Services whose favourites can be read by a link to the profile. */
export const OPEN_PROFILES = ['soundcloud', 'yandex', 'deezer'] as const satisfies readonly SourceId[];
export type OpenProfile = (typeof OPEN_PROFILES)[number];

export async function favouritesOf(
  source: OpenProfile,
  profile: string,
  options: FavouritesOptions,
): Promise<Track[]> {
  const provider = providerOf(source);
  if (!provider.getFavourites) throw new ProviderError('unsupported', source, 'No favourites here');
  const url = findUrl(profile);
  let address = url?.toString() ?? profile.trim();
  if (url && isShortLink(url)) {
    const { signal } = options;
    const response = await request(source, address, { signal, headers: { 'User-Agent': MOBILE_USER_AGENT } });
    address = response.url;
  }
  return provider.getFavourites(address, options);
}

export interface Added {
  added: number;
  /** So many were among the favourite ones already. */
  known: number;
}

/** Adds songs of another player to the favourite ones, in the same order and without repeats. */
export async function addFavourites(tracks: readonly Track[]): Promise<Added> {
  const fresh = missingIn(await likedTracks(), tracks);
  if (fresh.length > 0) await changeLikes(fresh, true);
  return { added: fresh.length, known: tracks.length - fresh.length };
}

/** Keeps a playlist with all of its songs. If its beginning has been kept before, the rest joins it. */
export async function saveWhole(
  ref: CollectionRef,
  title: string,
  artworkUrl: string | undefined,
  tracks: readonly Track[],
): Promise<number> {
  const saved = await savedPlaylistId(ref);
  if (saved !== null) await addToPlaylist(saved, tracks);
  const id = saved ?? (await createPlaylist(title, tracks, { ref, artworkUrl }));
  refreshLibrary('playlists');
  return id;
}
