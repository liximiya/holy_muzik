import { useQuery } from '@tanstack/react-query';
import HolyPlayer, { type DeviceSong } from 'holy-player';
import { PermissionsAndroid, Platform, type Permission } from 'react-native';

import { prepareDatabase } from '@/db/client';
import { downloadedTracks } from '@/db/library';
import { phoneChanges } from '@/db/phone';
import { queryClient } from '@/lib/queryClient';
import { describeSong, inOwnWords } from '@/providers/LocalProvider';
import type { Track } from '@/providers/types';

const PERMISSION: Permission =
  Number(Platform.Version) >= 33
    ? PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO
    : PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE;

export const PHONE_KEY = ['phoneMusic'];

interface Phone {
  songs: Track[];
  /** Those the user has taken out of the app. Their files are still there. */
  hidden: Track[];
  /** Ids of those the user has given a name or a cover of their own. */
  edited: ReadonlySet<string>;
}

/** Songs of the phone, newest first, called as the user calls them; `null` while the app may not look at them. */
async function readPhone(): Promise<Phone | null> {
  if (!(await PermissionsAndroid.check(PERMISSION))) return null;
  await prepareDatabase();
  const [files, changes] = await Promise.all([HolyPlayer.getDeviceMusic(), phoneChanges()]);
  const edited = [...changes.values()].filter(({ title, artist, ownCover }) => title ?? artist ?? ownCover);
  const phone: Phone = { songs: [], hidden: [], edited: new Set(edited.map(({ trackId }) => trackId)) };
  for (const file of JSON.parse(files) as DeviceSong[]) {
    const track = describeSong(file);
    const change = changes.get(track.id);
    (change?.isHidden ? phone.hidden : phone.songs).push(change ? inOwnWords(track, change) : track);
  }
  return phone;
}

const PHONE = { queryKey: PHONE_KEY, queryFn: readPhone, staleTime: 60_000 };

/** For the search: everything that plays without the internet. Nothing is asked of the user. */
export async function phoneTracks(): Promise<Track[]> {
  const [saved, phone] = await Promise.all([
    queryClient.fetchQuery({ queryKey: ['library', 'downloads'], queryFn: downloadedTracks }),
    queryClient.fetchQuery(PHONE),
  ]);
  return [...saved, ...(phone?.songs ?? [])];
}

/** Reads the phone again and finds one of its songs. */
export async function phoneSong(trackId: string): Promise<Track | undefined> {
  const phone = await queryClient.fetchQuery({ ...PHONE, staleTime: 0 });
  return phone?.songs.find(({ id }) => id === trackId);
}

export function usePhoneMusic() {
  return useQuery(PHONE);
}

/** Asks for access. `blocked`: Android will not show its question any more, only the settings help. */
export async function allowPhoneMusic(): Promise<'granted' | 'denied' | 'blocked'> {
  const answer = await PermissionsAndroid.request(PERMISSION);
  await queryClient.invalidateQueries({ queryKey: PHONE_KEY });
  if (answer === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
  return answer === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied';
}
