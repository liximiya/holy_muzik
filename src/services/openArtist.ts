import type { ImperativeRouter } from 'expo-router';

import { mainArtist } from '@/providers/matching';
import type { CollectionSummary, Track } from '@/providers/types';
import { closePlayer, usePlayerView } from '@/store/playerView';

/** Opens the page of whoever sings this song. */
export function openArtist({ artist }: Pick<Track, 'artist'>, router: ImperativeRouter): void {
  if (usePlayerView.getState().isVisible) closePlayer();
  router.push({ pathname: '/artist', params: { name: mainArtist(artist) } });
}

/** Opens an album, a playlist, a chart or an artist. */
export function openCollection(item: CollectionSummary, router: ImperativeRouter): void {
  const { source, kind, sourceId: id, title, artworkUrl: cover } = item;
  if (kind === 'artist') router.push({ pathname: '/artist', params: { name: title, source, id, cover } });
  else router.push({ pathname: '/collection', params: { source, kind, id, title, cover } });
}
