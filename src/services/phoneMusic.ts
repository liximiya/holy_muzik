import { useQuery } from '@tanstack/react-query';
import HolyPlayer, { type DeviceSong } from 'holy-player';
import { PermissionsAndroid, Platform, type Permission } from 'react-native';

import { downloadedTracks } from '@/db/library';
import { queryClient } from '@/lib/queryClient';
import { describeSong } from '@/providers/LocalProvider';
import type { Track } from '@/providers/types';

const PERMISSION: Permission =
  Number(Platform.Version) >= 33
    ? PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO
    : PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE;

const KEY = ['phoneMusic'];

/** Songs of the phone, newest first; `null` while the app may not look at them. */
async function readPhone(): Promise<Track[] | null> {
  if (!(await PermissionsAndroid.check(PERMISSION))) return null;
  const songs = JSON.parse(await HolyPlayer.getDeviceMusic()) as DeviceSong[];
  return songs.map(describeSong);
}

/** For the search: everything that plays without the internet. Nothing is asked of the user. */
export async function phoneTracks(): Promise<Track[]> {
  const [saved, files] = await Promise.all([
    queryClient.fetchQuery({ queryKey: ['library', 'downloads'], queryFn: downloadedTracks }),
    queryClient.fetchQuery({ queryKey: KEY, queryFn: readPhone, staleTime: 60_000 }),
  ]);
  return [...saved, ...(files ?? [])];
}

export function usePhoneMusic() {
  return useQuery({ queryKey: KEY, queryFn: readPhone, staleTime: 60_000 });
}

/** Asks for access. `blocked`: Android will not show its question any more, only the settings help. */
export async function allowPhoneMusic(): Promise<'granted' | 'denied' | 'blocked'> {
  const answer = await PermissionsAndroid.request(PERMISSION);
  await queryClient.invalidateQueries({ queryKey: KEY });
  if (answer === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
  return answer === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied';
}
