import type { ImperativeRouter } from 'expo-router';

import type { CollectionSummary, Track } from '@/providers/types';
import { closePlayer, usePlayerView } from '@/store/playerView';

/** Opens the page of an artist. A song of theirs tells them from their namesakes. */
export function openArtist(name: string, router: ImperativeRouter, song?: string): void {
  if (usePlayerView.getState().isVisible) closePlayer();
  router.push({ pathname: '/artist', params: { name, song } });
}

/** Opens the page where a song of the phone gets another name or cover. */
export function openEditor({ id }: Pick<Track, 'id'>, router: ImperativeRouter): void {
  if (usePlayerView.getState().isVisible) closePlayer();
  router.push({ pathname: '/song', params: { id } });
}

/** Opens an album, a playlist, a chart or an artist. */
export function openCollection(item: CollectionSummary, router: ImperativeRouter): void {
  const { source, kind, sourceId: id, title, artworkUrl: cover } = item;
  if (kind === 'artist') router.push({ pathname: '/artist', params: { name: title, source, id, cover } });
  else router.push({ pathname: '/collection', params: { source, kind, id, title, cover } });
}
