import HolyPlayer from 'holy-player';

import {
  coverOf,
  lyricsFor,
  mergeLibrary,
  readLibrary,
  sharedDownloads,
  stampOf,
  takeCover,
  type Library,
} from '@/db/sync';
import { refreshLibrary } from '@/lib/queryClient';
import { useDownloads } from '@/store/downloads';
import { loadLikes } from '@/store/likes';

import type { Questions, SharedCover } from './words';

const isDone = (id: string) => useDownloads.getState().items[id]?.status === 'done';

/** The library and the songs that are really on this device. */
export async function stampHere(): Promise<string> {
  const { items } = useDownloads.getState();
  const songs = Object.values(items).filter(({ status }) => status === 'done').length;
  return `${await stampOf()} ${songs}`;
}

export async function takeLibrary(theirs: Library, follows: boolean) {
  const merged = await mergeLibrary(theirs, { follows });
  await loadLikes();
  (['likes', 'playlists', 'history', 'mixes'] as const).forEach(refreshLibrary);
  return merged;
}

export async function readCovers(uids: readonly string[]): Promise<SharedCover[]> {
  const covers: SharedCover[] = [];
  for (const uid of uids) {
    const found = await coverOf(uid);
    const picture = found && (await HolyPlayer.readPicture(found.cover));
    if (picture) covers.push({ uid, picture, coverAt: found.coverAt });
  }
  return covers;
}

export async function takeCovers(covers: readonly SharedCover[]): Promise<void> {
  for (const { uid, picture, coverAt } of covers) {
    const unneeded = await takeCover(uid, await HolyPlayer.keepPicture(picture), coverAt);
    if (unneeded) await HolyPlayer.forgetPicture(unneeded);
  }
  if (covers.length > 0) refreshLibrary('playlists');
}

type Answers = { [Name in keyof Questions]: (question: Questions[Name][0]) => Promise<Questions[Name][1]> };

/** The phone answers. It never asks: whoever wants something from it comes by itself. */
const answers: Answers = {
  stamp: async () => ({ stamp: await stampHere() }),
  merge: async ({ library }) => {
    const { covers } = await takeLibrary(library, false);
    const downloads = (await sharedDownloads()).filter(({ track }) => isDone(track.id));
    return { library: await readLibrary(), covers, downloads, stamp: await stampHere() };
  },
  covers: async ({ uids }) => ({ covers: await readCovers(uids) }),
  take: async ({ covers }) => {
    await takeCovers(covers);
    return { stamp: await stampHere() };
  },
  lyrics: async ({ ids }) => ({ lyrics: await lyricsFor(ids) }),
};

let last: Promise<unknown> = Promise.resolve();

/** One question at a time: a television and a computer may come together. */
export function answer(text: string): Promise<string> {
  const { name, ...question } = JSON.parse(text) as { name: keyof Questions };
  const work = async () => {
    const reply = answers[name] as ((question: unknown) => Promise<unknown>) | undefined;
    if (!reply) throw new Error('A question from a newer version');
    return JSON.stringify(await reply(question));
  };
  const next = last.then(work, work);
  last = next.catch(() => undefined);
  return next;
}
