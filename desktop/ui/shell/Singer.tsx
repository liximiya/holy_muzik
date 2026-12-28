import { useEffect } from 'react';

import { useArtistPhoto, useSingers } from '@/services/artists';
import { playerCover } from '@/services/artwork';
import { useCurrentTrack } from '@/store/player';

import { holy } from '../bridge';

const NOBODY = { name: '', photo: '' };

/** Finds the first artist of the song that plays: Discord shows their photo. */
export function Singer() {
  const track = useCurrentTrack();
  const [name] = useSingers({ artist: track?.artist ?? '', title: track?.title ?? '' });
  return name && track ? <Photo key={track.id + name} name={name} song={track.title} /> : null;
}

function Photo({ name, song }: { name: string; song: string }) {
  const photo = playerCover(useArtistPhoto(name, song) ?? undefined) ?? '';
  useEffect(() => {
    holy.tell('player:shown', { singer: { name, photo } });
    // The next song may be by somebody else.
    return () => holy.tell('player:shown', { singer: NOBODY });
  }, [name, photo]);
  return null;
}
