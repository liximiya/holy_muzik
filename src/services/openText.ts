import type { useRouter } from 'expo-router';

import { errorKey } from '@/i18n';
import { showToast } from '@/lib/toast';
import { openLink } from '@/services/import/links';
import { closePlayer, openPlayer } from '@/store/playerView';

import { rememberCollection } from './collections';
import { playTracks } from './player/controller';

/** Opens a pasted or shared link: a song starts playing in the open player, a playlist gets its screen. */
export async function openText(text: string, router: ReturnType<typeof useRouter>): Promise<boolean> {
  try {
    const opened = await openLink(text);
    if (opened.type === 'track') {
      openPlayer();
      await playTracks([opened.track]);
      return true;
    }
    const { collection } = opened;
    rememberCollection(collection);
    // The link may have come from another app while the player was open over everything.
    closePlayer();
    router.push({
      pathname: '/collection',
      params: {
        source: collection.source,
        kind: collection.kind,
        id: collection.sourceId,
        title: collection.title,
        cover: collection.artworkUrl,
      },
    });
    return true;
  } catch (error) {
    showToast({ key: errorKey(error) });
    return false;
  }
}
