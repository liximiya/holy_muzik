import { and, eq } from 'drizzle-orm';
import HolyPlayer from 'holy-player';

import { db } from '@/db/client';
import { lyrics } from '@/db/schema';
import { queryClient } from '@/lib/queryClient';
import { wait } from '@/lib/wait';
import { versionsOf } from '@/providers/matching';
import type { Track } from '@/providers/types';

import { changeWords, isSameLength, lyricsQuery } from '.';
import { findTexts, textsOf } from './find';
import { oddsOf, PER_SECOND, place, type Placed, type Text } from './fit';
import { join } from './join';
import { LIBRARIES } from './libraries';
import { writeLrc, type RawLyrics } from './lrc';

/** Half a minute of a song may well be its introduction. */
const ENOUGH_S = 40;
/** This much tells as much as the whole song. */
const PLENTY_MS = 150_000;

export interface Heard {
  /** The words at their new moments, or null if those have not changed. */
  moved: RawLyrics | null;
  /** There is no need to listen again when more of the song is on the phone. */
  isDone: boolean;
}

/** What the libraries have for the song that was heard last. `isEverything` is false if they do not answer. */
let known: { song: string; texts: Text[]; isEverything: boolean } | undefined;

/**
 * Listens to a song and puts every line of its words where the voice is. For that it compares what all
 * the libraries say. The words are moved even if only a part of the song is there yet: a guess is
 * better than what a single library says.
 */
export async function hearWords(track: Track, soundMs: number): Promise<Heard> {
  const query = lyricsQuery(track, soundMs);
  const words = await queryClient.fetchQuery(query);
  // Whoever has moved the words by hand knows better.
  if (!words?.synced || words.isHeard || words.shiftMs) return { moved: null, isDone: true };
  const heard = await HolyPlayer.hearLines(track.id);
  if (!heard || heard.lines.length < ENOUGH_S * PER_SECOND) return { moved: null, isDone: false };

  const { lines: ear, isWhole } = heard;
  const heardMs = (ear.length / PER_SECOND) * 1000;
  const lengthMs = words.soundMs || soundMs;
  // The recording is another one than was expected, so it needs other words.
  if (isWhole && !isSameLength(heardMs, lengthMs) && !isSameLength(heardMs, soundMs)) {
    return hearWords(track, heardMs);
  }

  const { texts, isEverything } = await askEverybody(track, lengthMs, words);
  const odds = oddsOf(ear);
  const isEdit = versionsOf(track.title).some((version) => version === 'sped' || version === 'slowed');
  const longer = isEdit ? (isWhole ? heardMs / lengthMs : 1) : undefined;
  const placed: Placed[] = [];
  for (const text of texts) {
    const found = place(text, odds, longer);
    if (found) placed.push(found);
    // The app has to answer to the finger in between.
    await wait(0);
  }
  const [first, ...more] = placed;
  if (!first) return { moved: null, isDone: isWhole };
  const joined = join([first, ...more], odds);

  // A small mistake in the speed of an edit shows itself only towards the end.
  const isEnough = isWhole || (!isEdit && (joined.isClear || heardMs > PLENTY_MS));
  const change = { synced: writeLrc(joined.lines), isHeard: isEnough && isEverything };
  if (change.synced === words.synced && !change.isHeard) return { moved: null, isDone: false };
  await db
    .update(lyrics)
    .set(change)
    .where(and(eq(lyrics.trackId, track.id), eq(lyrics.shiftMs, 0)));
  changeWords(track, (now) =>
    now.shiftMs || now.soundMs !== words.soundMs
      ? now
      : { ...now, ...change, others: undefined, isStretched: undefined },
  );
  return { moved: queryClient.getQueryData(query.queryKey) ?? null, isDone: change.isHeard };
}

/** The first libraries write the words better than the others. */
const placeOf = ({ library }: Text) => LIBRARIES.findIndex(([name]) => name === library);

async function askEverybody(track: Track, soundMs: number, words: RawLyrics) {
  const song = `${track.id} ${soundMs}`;
  if (known?.song !== song || !known.isEverything) {
    const others = await findTexts({ ...track, durationMs: soundMs }, LIBRARIES, words.library);
    const texts = [...textsOf(words), ...(others ?? [])].sort((a, b) => placeOf(a) - placeOf(b));
    known = { song, texts, isEverything: others !== null };
  }
  return known;
}
