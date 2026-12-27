import {
  allMixes,
  allOpinions,
  forgetOpinion,
  saveMix,
  saveOpinion,
  tracksOfMix,
  type Opinion,
} from '@/db/taste';
import type { Verdict } from '@/db/schema';
import { refreshLibrary } from '@/lib/queryClient';
import { artistKey } from '@/providers/matching';
import type { Track } from '@/providers/types';

import { artistOpinion, isRefusedBy, refusals, songOpinion } from './portrait';

/** What an opinion is about: a song, or everything by an artist. */
export type Subject = { track: Track } | { artist: string; artworkUrl?: string };

function describe(subject: Subject): Pick<Opinion, 'id' | 'name' | 'artworkUrl'> {
  if ('track' in subject) {
    const { track } = subject;
    return {
      id: songOpinion(track),
      name: `${track.artist} - ${track.title}`,
      artworkUrl: track.artworkUrl ?? null,
    };
  }
  const { artist, artworkUrl = null } = subject;
  return { id: artistOpinion(artistKey(artist)), name: artist, artworkUrl };
}

/** The favourites are counted together with the history. */
function refresh(): void {
  refreshLibrary('mixes');
  refreshLibrary('history');
}

export async function say(verdict: Verdict, subject: Subject): Promise<void> {
  await saveOpinion({ ...describe(subject), verdict });
  if (verdict === 'never') await leaveOutOfMixes(isRefusedBy(await refusals()));
  refresh();
}

/** The user has looked for this artist and opened their page. */
export async function noteInterest(artist: string, artworkUrl?: string): Promise<void> {
  await saveOpinion({ ...describe({ artist, artworkUrl }), verdict: 'sought' });
  refreshLibrary('history');
}

export async function takeBack(id: string): Promise<void> {
  await forgetOpinion(id);
  refresh();
}

export async function verdictOn(artist: string): Promise<Verdict | null> {
  const id = artistOpinion(artistKey(artist));
  return (await allOpinions()).find((opinion) => opinion.id === id)?.verdict ?? null;
}

/** Takes songs out of the playlists that are already made. */
export async function leaveOutOfMixes(isUnwanted: (track: Track) => boolean): Promise<void> {
  for (const mix of await allMixes()) {
    const tracks = await tracksOfMix(mix.id);
    const good = tracks.filter((track) => !isUnwanted(track));
    if (good.length < tracks.length) await saveMix(mix, good);
  }
}
