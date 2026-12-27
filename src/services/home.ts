import { queryOptions } from '@tanstack/react-query';

import { allPlaylists, likedTracks, recentTracks } from '@/db/library';
import { allMixes, type Mix } from '@/db/taste';
import { queryClient } from '@/lib/queryClient';

import { portraitQuery } from './taste/portrait';

const ORDER = ['week', 'day', 'news', 'forgotten', 'repeat'];
const placeOf = ({ id }: Mix) => {
  const [kind = '', number = '0'] = id.split('.');
  return ORDER.indexOf(kind) * 100 + Number(number);
};

/** Playlists made for the user, without the discoveries of the weeks before. */
export const mixesQuery = queryOptions({
  queryKey: ['library', 'mixes'],
  queryFn: async () => {
    const all = await allMixes();
    return all.filter(({ id }) => !id.startsWith('week.')).sort((a, b) => placeOf(a) - placeOf(b));
  },
});

export const playlistsQuery = queryOptions({ queryKey: ['library', 'playlists'], queryFn: allPlaylists });

export const recentQuery = queryOptions({
  queryKey: ['library', 'history'],
  queryFn: () => recentTracks(20),
});

/** What the user has put on, not what the app has offered. */
export const chosenQuery = queryOptions({
  queryKey: ['library', 'history', 'chosen'],
  queryFn: () => recentTracks(1, 'chosen'),
});

export const newestLikesQuery = queryOptions({
  queryKey: ['library', 'likes', 'newest'],
  queryFn: () => likedTracks(40),
});

/**
 * Everything the home page takes from the phone itself. Known before the page is drawn, it saves
 * putting the page together a second time, and nothing on it jumps.
 */
export async function readHome(): Promise<void> {
  await Promise.all([
    queryClient.prefetchQuery(mixesQuery),
    queryClient.prefetchQuery(playlistsQuery),
    queryClient.prefetchQuery(recentQuery),
    queryClient.prefetchQuery(chosenQuery),
    queryClient.prefetchQuery(newestLikesQuery),
    queryClient.prefetchQuery(portraitQuery),
  ]);
}
