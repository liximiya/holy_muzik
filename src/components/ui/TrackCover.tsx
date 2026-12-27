import { useQuery } from '@tanstack/react-query';
import type { ComponentProps } from 'react';

import type { Track } from '@/providers/types';
import { artworkQuery, lacksArtwork } from '@/services/artwork';
import { useSavedCover } from '@/store/downloads';

import { Cover } from './Cover';

type Props = Omit<ComponentProps<typeof Cover>, 'url' | 'spareUrl'> & { track: Track };

/** The cover of a song. If the list came without it, it is looked up while the row is visible. */
export function TrackCover(props: Props) {
  if (lacksArtwork(props.track)) return <FoundCover {...props} />;
  return <SongCover url={props.track.artworkUrl ?? null} {...props} />;
}

function FoundCover(props: Props) {
  const { data = null, isPending } = useQuery(artworkQuery(props.track));
  return <SongCover url={isPending ? undefined : data} {...props} />;
}

function SongCover({ track, ...props }: Props & Pick<ComponentProps<typeof Cover>, 'url'>) {
  const saved = useSavedCover(track.id);
  return <Cover spareUrl={saved} {...props} />;
}
