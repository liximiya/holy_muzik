import { queryOptions } from '@tanstack/react-query';
import HolyPlayer from 'holy-player';

import { saveArtwork } from '@/db/library';
import { artworkAt } from '@/lib/artwork';
import { queryClient } from '@/lib/queryClient';
import { providerOf } from '@/providers/registry';
import type { Track } from '@/providers/types';
import { showArtwork } from '@/store/player';

/** For the copies that are kept together with the downloads. */
export const SAVED_COVER_PX = 512;

/** For the notification and the widgets, where a cover may take half of the home screen. */
export function playerCover(url: string | undefined): string | undefined {
  // Old clips have no large picture.
  return artworkAt(url, url?.includes('i.ytimg.com') ? 512 : 800);
}

/** A long list asks for its covers a few at a time. */
const PARALLEL = 3;
let running = 0;
const waiting: (() => void)[] = [];

async function inTurn<T>(job: () => Promise<T>): Promise<T> {
  if (running >= PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  running += 1;
  try {
    return await job();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

/** Some services list songs without covers. Then the cover is looked up when the song is seen. */
export function lacksArtwork(track: Track): boolean {
  return !track.artworkUrl && providerOf(track.source).getArtwork !== undefined;
}

export function artworkQuery(track: Track) {
  return queryOptions({
    queryKey: ['artwork', track.id],
    queryFn: ({ signal }) =>
      inTurn(async () => {
        // Scrolled past while waiting for its turn.
        signal.throwIfAborted?.();
        const url = await providerOf(track.source).getArtwork?.(track, signal);
        if (url) await saveArtwork(track.id, url);
        return url ?? null;
      }),
    staleTime: Infinity,
    retry: false,
  });
}

/**
 * Gives a cover to a song that is about to play or be saved without one: on the screen,
 * in the notification, in the downloads. `substitute` is used if its own service has none.
 */
export async function provideArtwork(track: Track, substitute?: string): Promise<void> {
  if (track.artworkUrl) return;
  let url = substitute;
  if (lacksArtwork(track)) {
    url = (await queryClient.fetchQuery(artworkQuery(track)).catch(() => null)) ?? substitute;
  }
  if (!url) return;
  showArtwork(track.id, url);
  await HolyPlayer.setCover(track.id, playerCover(url) ?? url);
}
