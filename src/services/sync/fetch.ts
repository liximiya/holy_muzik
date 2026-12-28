import HolyPlayer from 'holy-player';

import { allRemovals } from '@/db/removals';
import { forgetTaken, readLibrary, takeDownload, takeLyrics } from '@/db/sync';
import { refreshLibrary } from '@/lib/queryClient';
import { download } from '@/services/downloads';
import { updateDownloads, useDownloads } from '@/store/downloads';
import { readJson, writeJson } from '@/store/storage';

import { missingLooks, readCovers, stampHere, takeCovers, takeLibrary, takeLooks } from './library';
import type { Questions, Stage } from './words';

/** Words of so many songs come at once, and so many pictures. */
const WORDS = 100;
const LOOKS = 4;

const memoryOf = (peer: string) => `sync.${peer}`;

async function ask<Name extends keyof Questions>(
  peer: string,
  name: Name,
  question: Questions[Name][0],
): Promise<Questions[Name][1]> {
  return JSON.parse(
    await HolyPlayer.syncAsk(peer, JSON.stringify({ name, ...question })),
  ) as Questions[Name][1];
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * On a television or a computer: makes the library here and the one on the phone the same, and
 * brings the downloaded songs over. `onStage` is silent as long as there is nothing to do.
 */
export async function syncWith(peer: string, onStage: (stage: Stage) => void): Promise<void> {
  const { stamp: before } = await ask(peer, 'stamp', {});
  const memory = readJson<{ here: string; there: string }>(memoryOf(peer));
  if (memory?.here === (await stampHere()) && memory.there === before)
    return onStage({ stage: 'done', songs: 0 });

  onStage({ stage: 'library' });
  const theirs = await ask(peer, 'merge', { library: await readLibrary() });
  const { songs, covers, renewed } = await takeLibrary(theirs.library, true);
  if (covers.length > 0) await takeCovers((await ask(peer, 'covers', { uids: covers })).covers);
  let there = theirs.stamp;
  if (theirs.covers.length > 0) {
    there = (await ask(peer, 'take', { covers: await readCovers(theirs.covers) })).stamp;
  }
  // The words of a song that is called differently now may be other ones as well.
  for (let i = 0; i < renewed.length; i += WORDS) {
    await takeLyrics((await ask(peer, 'lyrics', { ids: renewed.slice(i, i + WORDS) })).lyrics);
  }
  const looks = await missingLooks(theirs.library);
  for (let i = 0; i < looks.length; i += LOOKS) {
    const part = looks.slice(i, i + LOOKS);
    await takeLooks(part, (await ask(peer, 'looks', { ids: part.map(([id]) => id) })).pictures);
  }
  const isWhole = await bringSongs(peer, theirs.downloads, onStage);
  if (isWhole === 'full') return onStage({ stage: 'full' });
  if (isWhole) writeJson(memoryOf(peer), { here: await stampHere(), there });
  onStage({ stage: 'done', songs });
}

/** Answers whether all of them are here now. */
async function bringSongs(
  peer: string,
  downloads: Questions['merge'][1]['downloads'],
  onStage: (stage: Stage) => void,
): Promise<boolean | 'full'> {
  const removed = await allRemovals();
  const { items } = useDownloads.getState();
  const missing = downloads.filter(({ track, addedAt }) => {
    const status = items[track.id]?.status;
    return (status === undefined || status === 'failed') && addedAt > (removed.get(`down:${track.id}`) ?? -1);
  });
  let isWhole = true;
  for (const [done, { track, addedAt }] of missing.entries()) {
    onStage({ stage: 'songs', done, total: missing.length });
    if (done % WORDS === 0) {
      const ids = missing.slice(done, done + WORDS).map((one) => one.track.id);
      await takeLyrics((await ask(peer, 'lyrics', { ids })).lyrics);
    }
    // Written down first: files that nobody has asked for are deleted.
    await takeDownload(track, addedAt);
    try {
      const { bytes, cover } = JSON.parse(await HolyPlayer.syncFetch(peer, track.id)) as {
        bytes: number;
        cover: string | null;
      };
      updateDownloads([{ id: track.id, status: 'done', percent: 100, bytes, cover }]);
    } catch (error) {
      await forgetTaken(track.id);
      const message = messageOf(error);
      if (message.includes('no-room')) return 'full';
      if (message.includes('gone')) throw error;
      isWhole = false;
      // The phone has deleted it meanwhile, or this device cannot read its file: then it loads its own.
      if (!message.includes('none')) void download([track]);
    }
    if (done % 10 === 9) refreshLibrary('downloads');
  }
  if (missing.length > 0) refreshLibrary('downloads');
  return isWhole;
}
