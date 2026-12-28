import HolyPlayer from 'holy-player';

import { describeTrack } from '@/db/phone';
import { savedTrack, savedTracks } from '@/db/library';
import {
  atHome,
  coverOf,
  lyricsFor,
  mergeLibrary,
  readLibrary,
  sharedDownloads,
  sharedFiles,
  stampOf,
  takeCover,
  type Library,
} from '@/db/sync';
import { isComputer } from '@/lib/computer';
import { device } from '@/lib/device';
import { refreshLibrary } from '@/lib/queryClient';
import { describeInQueue } from '@/services/player/controller';
import { useDownloads } from '@/store/downloads';
import { loadLikes } from '@/store/likes';
import { readJson, writeJson } from '@/store/storage';

import type { Questions, SharedCover } from './words';

/** Only a phone gives its own files to others. */
const me = device.isTv || isComputer ? null : device.id;

const isDone = (id: string) => useDownloads.getState().items[id]?.status === 'done';

/** The library and the songs that are really on this device. */
export async function stampHere(): Promise<string> {
  const { items } = useDownloads.getState();
  const songs = Object.values(items).filter(({ status }) => status === 'done').length;
  return `${await stampOf()} ${songs}`;
}

export async function takeLibrary(theirs: Library, follows: boolean) {
  const merged = await mergeLibrary(theirs, { follows, me });
  for (const track of await savedTracks(merged.renewed)) await describeInQueue(track);
  await loadLikes();
  (['likes', 'playlists', 'history', 'mixes'] as const).forEach(refreshLibrary);
  if (merged.renewed.length > 0) refreshLibrary('downloads');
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

const LOOKS = 'sync.looks';

/** Files of the phone whose cover is not here yet, or is another one now. */
export async function missingLooks({ looks = {} }: Library): Promise<[id: string, look: string][]> {
  const known = readJson<Record<string, string>>(LOOKS) ?? {};
  // The user may have taken the song out here.
  const here = await savedTracks(Object.keys(looks));
  return here.flatMap(({ id, artworkUrl }) => {
    const look = looks[id];
    return look && (known[id] !== look || !artworkUrl) ? [[id, look] as [string, string]] : [];
  });
}

export async function takeLooks(
  looks: readonly [id: string, look: string][],
  pictures: Readonly<Record<string, string>>,
): Promise<void> {
  if (looks.length === 0) return;
  const known = readJson<Record<string, string>>(LOOKS) ?? {};
  for (const [id, look] of looks) {
    known[id] = look;
    const picture = pictures[id];
    const track = await savedTrack(id);
    if (!picture || !track) continue;
    const changed = { ...track, artworkUrl: await HolyPlayer.keepPicture(picture) };
    await describeTrack(changed);
    await describeInQueue(changed);
    if (track.artworkUrl) await HolyPlayer.forgetPicture(track.artworkUrl);
  }
  writeJson(LOOKS, known);
  (['likes', 'playlists', 'history', 'downloads'] as const).forEach(refreshLibrary);
}

type Answers = { [Name in keyof Questions]: (question: Questions[Name][0]) => Promise<Questions[Name][1]> };

/** The phone answers. It never asks: whoever wants something from it comes by itself. */
const answers: Answers = {
  stamp: async () => ({ stamp: await stampHere() }),
  merge: async ({ library }) => {
    const { covers } = await takeLibrary(library, false);
    const downloads = (await sharedDownloads(me)).filter(({ track }) => isDone(track.id));
    const files = me === null ? [] : await sharedFiles(me);
    // Nothing else on the phone can be asked for.
    await HolyPlayer.syncOffer(JSON.stringify(files.map(({ own, track }) => ({ ...track, own }))));
    downloads.push(...files.map(({ track, addedAt }) => ({ track, addedAt })));
    return { library: await readLibrary(me), covers, downloads, stamp: await stampHere() };
  },
  covers: async ({ uids }) => ({ covers: await readCovers(uids) }),
  take: async ({ covers }) => {
    await takeCovers(covers);
    return { stamp: await stampHere() };
  },
  looks: async ({ ids }) => {
    const pictures: Record<string, string> = {};
    for (const id of ids) {
      const track = await savedTrack(atHome(id, me) ?? '');
      const picture = track?.artworkUrl && (await HolyPlayer.readPicture(track.artworkUrl));
      if (picture) pictures[id] = picture;
    }
    return { pictures };
  },
  lyrics: async ({ ids }) => ({ lyrics: await lyricsFor(ids, me) }),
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
