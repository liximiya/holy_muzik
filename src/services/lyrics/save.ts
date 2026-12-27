import { downloadsWithoutLyrics } from '@/db/library';
import { queryClient } from '@/lib/queryClient';
import { wait } from '@/lib/wait';
import { ProviderError, type Track } from '@/providers/types';
import { isAtHand } from '@/store/downloads';

import { lyricsQuery } from '.';
import { hearWords } from './hear';

/** Listening is work, and a phone in a pocket must stay cool: it rests for so many times as long. */
const REST = 2;
/** An album or a playlist. The songs of a whole library are listened to when they play. */
const MANY = 30;

/** Their words have been found, but nobody has listened to these songs yet. */
const unheard = new Map<string, Track>();
let listened = 0;

/** Finds the lyrics of downloaded songs, so that they too are there without internet. */
export async function saveLyricsOfDownloads(): Promise<void> {
  await findAll();
  await hearAll();
}

const findAll = alone(async () => {
  const tried = new Set<string>();
  const left = async () => (await downloadsWithoutLyrics()).filter(({ id }) => !tried.has(id));
  // More songs may be downloaded meanwhile, hence the second look.
  for (let songs = await left(); songs.length > 0; songs = await left()) {
    for (const track of songs) {
      tried.add(track.id);
      // One at a time: the libraries are free.
      await queryClient.fetchQuery(lyricsQuery(track));
      unheard.set(track.id, track);
    }
  }
});

const hearAll = alone(async () => {
  const next = () => (listened < MANY ? [...unheard.values()].find(isAtHand) : undefined);
  for (let song = next(); song; song = next()) {
    unheard.delete(song.id);
    listened += 1;
    const began = Date.now();
    await hearWords(song, song.durationMs);
    await wait(REST * (Date.now() - began));
  }
});

/** Never twice at once. If there is no connection, or a library is down, the rest is left for another time. */
function alone(work: () => Promise<void>): () => Promise<void> {
  let isBusy = false;
  return async () => {
    if (isBusy) return;
    isBusy = true;
    try {
      await work();
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
    } finally {
      isBusy = false;
    }
  };
}
