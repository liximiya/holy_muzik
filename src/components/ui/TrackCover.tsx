import { useQuery } from '@tanstack/react-query';
import type { ComponentProps } from 'react';

import type { Track } from '@/providers/types';
import { artworkQuery, lacksArtwork } from '@/services/artwork';
import { useSavedCover } from '@/store/downloads';

import { Cover } from './Cover';

type Props = Omit<ComponentProps<typeof Cover>, 'url' | 'spareUrl'> & { track: Track };

/** The cover of a song. If the list came without it, it is looked up while the row is visible. */
export function TrackCover(props: Props) {
  return lacksArtwork(props.track) ? <FoundCover {...props} /> : <SongCover {...props} />;
}

function FoundCover({ track, ...props }: Props) {
  const { data } = useQuery(artworkQuery(track));
  return <SongCover track={data ? { ...track, artworkUrl: data } : track} {...props} />;
}

function SongCover({ track, ...props }: Props) {
  const saved = useSavedCover(track.id);
  return <Cover url={track.artworkUrl} spareUrl={saved} {...props} />;
}
