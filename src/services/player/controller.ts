import HolyPlayer, { type PlayerState } from 'holy-player';
import { AppState } from 'react-native';

import { prepareDatabase } from '@/db/client';
import { addToHistory, savedTrack } from '@/db/library';
import { silenceKey } from '@/i18n';
import { isComputer } from '@/lib/computer';
import { refreshLibrary } from '@/lib/queryClient';
import { shuffled } from '@/lib/random';
import { showToast } from '@/lib/toast';
import { wait } from '@/lib/wait';
import type { Track } from '@/providers/types';
import { playerCover, provideArtwork } from '@/services/artwork';
import { songsAtHand, streamTracks } from '@/services/stream';
import { songsFor } from '@/services/taste/suggest';
import { isAtHand, useDownloads } from '@/store/downloads';
import { changeLikes, loadLikes, useLikes } from '@/store/likes';
import {
  currentPosition,
  selectIsOffline,
  selectTrack,
  usePlayer,
  type PlayerStore,
  type RepeatMode,
} from '@/store/player';
import { openPlayer } from '@/store/playerView';
import { useSettings } from '@/store/settings';
import { readJson, writeJson } from '@/store/storage';

import { createListeningCounter } from './listening';
import { nextAtHand, without } from './queue';
import { similarTracks } from './similar';

/**
 * Everything the user can do with playback. The queue shown on screen lives in
 * `usePlayer`; the native player holds an identical copy and does the playing.
 */

/** The native player starts empty and receives the saved queue on the first "play". */
let isQueueLoaded = false;

/**
 * After a tap the screen changes at once, without waiting for the player. Reports
 * about the previous track that are still on their way are ignored meanwhile.
 */
let expected: { index: number; until: number } | null = null;

/** The cover for the notification and the widgets. */
function coverOf(track: Track): string | undefined {
  const { cover } = useDownloads.getState().items[track.id] ?? {};
  return cover ?? playerCover(track.artworkUrl);
}

function pack(tracks: readonly Track[]): string {
  return JSON.stringify(tracks.map((track) => ({ ...track, cover: coverOf(track) })));
}

function expect(index: number, positionMs = 0, change: Partial<PlayerStore> = {}): void {
  expected = { index, until: Date.now() + 1500 };
  const track = (change.queue ?? usePlayer.getState().queue)[index];
  // One change, not two: whoever watches the store must not see a mixture of both tracks.
  usePlayer.setState({
    ...change,
    index,
    positionMs,
    timestamp: Date.now(),
    durationMs: track?.durationMs ?? 0,
    isPlaying: false,
    wantsToPlay: true,
    status: 'buffering',
    playingFrom: null,
  });
}

// Commands

export interface PlayOptions {
  title?: string;
  shuffle?: boolean;
  isStream?: boolean;
  /** Not the user but the app has put this list together. */
  isOffered?: boolean;
}

export async function playTracks(
  tracks: readonly Track[],
  index = 0,
  { title, shuffle = false, isStream = false, isOffered = false }: PlayOptions = {},
): Promise<void> {
  if (tracks.length === 0) return;
  let queue = [...tracks];
  let start = index;
  if (shuffle) {
    queue = shuffled(queue);
    start = 0;
  }
  similarTo = null;
  lastHeard = null;
  chosenId = shuffle || index === 0 ? null : (tracks[index]?.id ?? null);
  expect(start, 0, {
    queue,
    originalQueue: shuffle ? [...tracks] : null,
    queueTitle: title ?? null,
    isStream,
    isOffered,
    similarFrom: null,
  });
  const isFirst = !isQueueLoaded;
  isQueueLoaded = true;
  saveQueue();
  // A computer has the connection for both at once, and the queue is seen beside the song.
  if (isComputer) void continueWithSimilar();
  await HolyPlayer.setQueue(pack(queue), start, 0, true);
  // The mode of the last time is known only to the app until the player starts to work.
  if (isFirst) await HolyPlayer.setRepeat(usePlayer.getState().repeat);
}

/** Starts endless music to the user's taste. */
export async function playStream(title: string): Promise<void> {
  const tracks = await streamTracks(usePlayer.getState().queue.slice(-REMEMBERED));
  await playTracks(tracks, 0, { title, isStream: true });
  // Endless music that repeats one song forever is not what was asked for.
  if (usePlayer.getState().repeat !== 'off') await setRepeat('off');
}

async function loadSavedQueue(play: boolean): Promise<void> {
  const { queue, index, repeat } = usePlayer.getState();
  if (queue.length === 0) return;
  isQueueLoaded = true;
  const position = currentPosition();
  if (play) expect(index, position);
  await HolyPlayer.setQueue(pack(queue), index, position, play);
  await HolyPlayer.setRepeat(repeat);
}

/** Goes on with the endless music, or starts it. */
export async function resumeStream(title: string): Promise<void> {
  const { isStream, wantsToPlay } = usePlayer.getState();
  if (!isStream) await playStream(title);
  else if (!wantsToPlay) await togglePlay();
}

export async function togglePlay(): Promise<void> {
  if (!isQueueLoaded) return loadSavedQueue(true);
  if (usePlayer.getState().wantsToPlay) {
    usePlayer.setState({ wantsToPlay: false });
    await HolyPlayer.pause();
  } else {
    usePlayer.setState({ wantsToPlay: true });
    await HolyPlayer.play();
  }
}

/** A tap on the current song in a list shows it instead of starting it over. A paused one plays on. */
export function showCurrent(): void {
  if (!usePlayer.getState().wantsToPlay) void togglePlay();
  openPlayer();
}

export async function pause(): Promise<void> {
  if (isQueueLoaded) await HolyPlayer.pause();
}

export async function skipTo(index: number): Promise<void> {
  if (!usePlayer.getState().queue[index]) return;
  expect(index);
  if (!isQueueLoaded) return loadSavedQueue(true);
  await HolyPlayer.skipTo(index);
}

/** The user wants this very song. */
export async function choose(index: number): Promise<void> {
  chosenId = usePlayer.getState().queue[index]?.id ?? null;
  await skipTo(index);
}

export async function next(): Promise<void> {
  const { queue, index, repeat } = usePlayer.getState();
  const target = index + 1 < queue.length ? index + 1 : repeat === 'all' ? 0 : null;
  if (target !== null) await skipTo(target);
}

export async function previous(): Promise<void> {
  const { index } = usePlayer.getState();
  if (currentPosition() > 4000 || index === 0) await seekTo(0);
  else await skipTo(index - 1);
}

/** A swipe always goes to the song before, however long this one has played. */
export async function previousTrack(): Promise<void> {
  const { index } = usePlayer.getState();
  if (index === 0) await seekTo(0);
  else await skipTo(index - 1);
}

export async function seekTo(positionMs: number): Promise<void> {
  usePlayer.setState({ positionMs, timestamp: Date.now() });
  if (isQueueLoaded) await HolyPlayer.seekTo(positionMs);
  else savePosition();
}

export async function setRepeat(repeat: RepeatMode): Promise<void> {
  usePlayer.setState({ repeat });
  savePosition();
  if (isQueueLoaded) await HolyPlayer.setRepeat(repeat);
}

export async function toggleShuffle(): Promise<void> {
  const { queue, index, originalQueue } = usePlayer.getState();
  const current = queue[index];
  if (!current) return;
  let order: Track[];
  if (originalQueue) {
    order = originalQueue;
  } else {
    order = [current, ...shuffled(queue.filter((_, i) => i !== index))];
  }
  const at = Math.max(
    0,
    order.findIndex((track) => track.id === current.id),
  );
  usePlayer.setState({
    queue: order,
    index: at,
    originalQueue: originalQueue ? null : queue,
    similarFrom: null,
  });
  expected = { index: at, until: Date.now() + 1500 };
  saveQueue();
  if (isQueueLoaded) await HolyPlayer.reorder(pack(order), at);
}

async function insert(tracks: readonly Track[], at: number, isSimilar = false): Promise<void> {
  const { queue, originalQueue, similarFrom } = usePlayer.getState();
  usePlayer.setState({
    queue: [...queue.slice(0, at), ...tracks, ...queue.slice(at)],
    originalQueue: originalQueue && [...originalQueue, ...tracks],
    similarFrom: isSimilar
      ? (similarFrom ?? at)
      : similarFrom !== null && at <= similarFrom
        ? similarFrom + tracks.length
        : similarFrom,
  });
  saveQueue();
  if (isQueueLoaded) await HolyPlayer.insert(pack(tracks), at);
}

export async function playNext(tracks: readonly Track[]): Promise<void> {
  const { queue, index } = usePlayer.getState();
  if (queue.length === 0) return playTracks(tracks);
  await insert(tracks, index + 1);
}

/** After what the user has chosen, but before what the app has added. */
export async function addToQueue(tracks: readonly Track[]): Promise<void> {
  const { queue, index, similarFrom } = usePlayer.getState();
  if (queue.length === 0) return playTracks(tracks);
  await insert(tracks, Math.max(index + 1, similarFrom ?? queue.length));
}

export async function removeFromQueue(at: number): Promise<void> {
  const { queue, index, originalQueue, similarFrom } = usePlayer.getState();
  const removed = queue[at];
  if (!removed || at === index) return;
  usePlayer.setState({
    queue: queue.filter((_, i) => i !== at),
    index: at < index ? index - 1 : index,
    originalQueue: originalQueue && originalQueue.filter((track) => track.id !== removed.id),
    similarFrom: similarFrom !== null && at < similarFrom ? similarFrom - 1 : similarFrom,
  });
  expected = null;
  saveQueue();
  if (isQueueLoaded) await HolyPlayer.remove(at);
}

/** From here on the songs in the queue are not the user's own choice. */
function offeredFrom({ queue, isStream, isOffered, similarFrom }: PlayerStore): number {
  return isStream || isOffered ? 0 : (similarFrom ?? queue.length);
}

/** Whether the app, and not the user, has chosen the present song. */
export const selectIsOffered = (state: PlayerStore) => state.index >= offeredFrom(state);

/** Puts other songs after the first `kept` ones. What is playing goes on without a break. */
async function replaceRest(kept: number, tracks: readonly Track[]): Promise<void> {
  const { queue, index } = usePlayer.getState();
  const changed = [...queue.slice(0, kept), ...tracks];
  usePlayer.setState({ queue: changed });
  saveQueue();
  if (isQueueLoaded) await HolyPlayer.reorder(pack(changed), index);
}

/** The user does not want to be offered some songs: those that are still to come go away, and so does the present one. */
export async function leaveOut(isRefused: (track: Track) => boolean): Promise<void> {
  const state = usePlayer.getState();
  const { queue, index } = state;
  const first = Math.max(index + 1, offeredFrom(state));
  const rest = queue.slice(first);
  const good = rest.filter((track) => !isRefused(track));
  if (good.length < rest.length) await replaceRest(first, good);
  const current = queue[index];
  if (!current || !selectIsOffered(state) || !isRefused(current)) return;
  if (usePlayer.getState().queue.length > index + 1) await next();
  else await pause();
}

/** A song has got another name or cover. */
export async function describeInQueue(track: Track): Promise<void> {
  const { queue, originalQueue } = usePlayer.getState();
  if (!queue.some(({ id }) => id === track.id)) return;
  const change = (tracks: Track[]) => tracks.map((item) => (item.id === track.id ? track : item));
  usePlayer.setState({ queue: change(queue), originalQueue: originalQueue && change(originalQueue) });
  saveQueue();
  if (isQueueLoaded) await HolyPlayer.describe(pack([track]));
}

/** These songs are no longer in the app. If one of them is playing, the next one follows. */
export async function dropFromQueue(ids: ReadonlySet<string>): Promise<void> {
  const state = usePlayer.getState();
  const left = without(ids, state);
  if (!left) return;
  const { queue, index, similarFrom, goesOn, isOver } = left;
  const originalQueue = state.originalQueue && state.originalQueue.filter(({ id }) => !ids.has(id));
  if (goesOn) {
    usePlayer.setState({ queue, index, similarFrom, originalQueue });
    expected = null;
    saveQueue();
    if (isQueueLoaded) await HolyPlayer.reorder(pack(queue), index);
    return;
  }
  const isPlaying = state.wantsToPlay && !isOver;
  expect(index, 0, { queue, similarFrom, originalQueue });
  if (!isPlaying) usePlayer.setState({ wantsToPlay: false, status: 'idle' });
  saveQueue();
  if (isQueueLoaded) await HolyPlayer.setQueue(pack(queue), index, 0, isPlaying);
}

export async function moveInQueue(from: number, to: number): Promise<void> {
  const { queue, index } = usePlayer.getState();
  const moved = queue[from];
  if (!moved || from === to || to < 0 || to >= queue.length) return;
  const reordered = queue.filter((_, i) => i !== from);
  reordered.splice(to, 0, moved);
  let current = index;
  if (from === index) current = to;
  else if (from < index && to >= index) current -= 1;
  else if (from > index && to <= index) current += 1;
  usePlayer.setState({ queue: reordered, index: current });
  saveQueue();
  if (isQueueLoaded) await HolyPlayer.move(from, to);
}

export async function setSleepTimer(minutes: number | 'end-of-track' | null): Promise<void> {
  const delay = typeof minutes === 'number' ? minutes * 60_000 : 0;
  await HolyPlayer.setSleepTimer(delay, minutes === 'end-of-track');
}

// The saved queue

type SavedQueue = Pick<PlayerStore, 'queue' | 'originalQueue' | 'queueTitle' | 'isStream' | 'isOffered'>;

function saveQueue(): void {
  const { queue, originalQueue, queueTitle, isStream, isOffered } = usePlayer.getState();
  writeJson('player.queue', { queue, originalQueue, queueTitle, isStream, isOffered } satisfies SavedQueue);
  savePosition();
}

function savePosition(): void {
  const { index, repeat } = usePlayer.getState();
  writeJson('player.position', { index, repeat, positionMs: currentPosition() });
}

function restoreQueue(): void {
  const saved = readJson<SavedQueue>('player.queue');
  const place = readJson<{ index: number; repeat: RepeatMode; positionMs: number }>('player.position');
  const track = saved?.queue[place?.index ?? 0];
  if (!saved || !track) return;
  usePlayer.setState({
    ...saved,
    index: place?.index ?? 0,
    repeat: place?.repeat ?? 'off',
    positionMs: place?.positionMs ?? 0,
    durationMs: track.durationMs,
  });
}

// Reports of the native player

function onState(state: PlayerState): void {
  const before = usePlayer.getState();
  // An empty player knows nothing about the restored queue, only when it has to fall asleep.
  if (state.trackId === null && before.queue.length > 0) {
    usePlayer.setState({ sleepAt: state.sleepAt, sleepsAtEnd: state.sleepsAtEnd });
    return;
  }
  if (expected && Date.now() < expected.until && state.index !== expected.index) return;
  expected = null;

  const track = before.queue[state.index];
  const isOtherTrack = state.trackId !== selectTrack(before)?.id;
  usePlayer.setState({
    index: state.index >= 0 ? state.index : before.index,
    isPlaying: state.isPlaying,
    wantsToPlay: state.wantsToPlay && state.status !== 'ended',
    status: state.status,
    positionMs: state.positionMs,
    timestamp: state.timestamp,
    durationMs: state.durationMs || track?.durationMs || 0,
    sleepAt: state.sleepAt,
    sleepsAtEnd: state.sleepsAtEnd,
    ...(isOtherTrack && { playingFrom: null }),
  });
  if (isOtherTrack || !state.isPlaying) savePosition();
  if (state.isPlaying || state.status === 'ended') void continueWithSimilar();
  if (state.status === 'offline' && (before.status !== 'offline' || isOtherTrack)) {
    void goOnOffline().catch(() => undefined);
  }
}

/** The song the user has pointed at. Without a connection it is waited for. */
let chosenId: string | null = null;
/** The song that was left because it could not be played, and not because the user did not like it. */
let failedId: string | null = null;
/** The connection is often lost only for a moment… */
const OUTAGE_MS = 4000;
/** …but if it was not, then the next song does not wait for it again. */
const CUT_OFF_MS = 10 * 60_000;
let cutOffAt = 0;

/** There is no connection, and the song whose turn has come is not on the phone: others from there play on. */
async function goOnOffline(): Promise<void> {
  const id = selectTrack(usePlayer.getState())?.id;
  const isStuck = () => {
    const now = usePlayer.getState();
    return selectIsOffline(now) && selectTrack(now)?.id === id;
  };
  if (Date.now() - cutOffAt > CUT_OFF_MS) await wait(OUTAGE_MS);
  if (id === undefined || !isStuck()) return;
  // A song in the middle is another matter: it has been heard, and now there is no more of it.
  if (id === chosenId && usePlayer.getState().positionMs < 1000) return;

  let next = -1;
  if (usePlayer.getState().isStream) {
    const songs = await songsAtHand(usePlayer.getState().queue.slice(-REMEMBERED));
    if (songs.length === 0 || !isStuck()) return;
    next = usePlayer.getState().index + 1;
    await replaceRest(next, songs);
  } else {
    const { queue, index, repeat } = usePlayer.getState();
    next = nextAtHand(queue, index, repeat === 'all', isAtHand);
    if (next < 0) return;
  }
  cutOffAt = Date.now();
  failedId = id;
  await skipTo(next);
  showToast({ key: 'toast.offline' });
}

/** The track whose similar ones have already been looked for. */
let similarTo: string | null = null;
/** The last song that was not skipped: it steers the choice of the next ones. */
let lastHeard: Track | null = null;
/** Most failures pass in a moment, and the queue must not stay empty because of them. */
const LOOK_AGAIN_AFTER_MS = [2000, 6000, 20_000];
let looks = 0;
let looksFor: string | null = null;
const MOST_LOOKS = 8;
/** Songs that must not come back in the same evening. */
const REMEMBERED = 200;

/**
 * What the similar songs should be similar to. Always to the user's own choice, or the
 * music would drift away with every batch, and then to what they have listened to.
 */
function seedsOf({ queue, similarFrom }: Pick<PlayerStore, 'queue' | 'similarFrom'>): Track[] {
  const chosen = queue.slice(0, similarFrom ?? queue.length);
  const other = similarFrom === null ? chosen[Math.floor(Math.random() * chosen.length)] : lastHeard;
  return [...new Set([chosen[chosen.length - 1], other])].filter((track): track is Track => !!track);
}

/** So many songs are a list with a character of its own, and not just a few songs one after another. */
const LIST = 5;
const LONGEST_LIST = 300;
const BATCH = 20;
/** After this the simpler way is taken. */
const LONGEST_LOOK_MS = 8000;

/** What to play when the user's own choice is over. */
async function songsAfter(state: Pick<PlayerStore, 'queue' | 'similarFrom'>): Promise<Track[]> {
  const { queue, similarFrom } = state;
  const played = queue.slice(-REMEMBERED);
  const chosen = queue.slice(0, similarFrom ?? queue.length).slice(-LONGEST_LIST);
  if (new Set(chosen.map(({ artist }) => artist)).size >= LIST) {
    const round = Math.floor((queue.length - chosen.length) / BATCH);
    const found = await Promise.race([
      songsFor(chosen, round, played).catch(() => []),
      wait(LONGEST_LOOK_MS).then((): Track[] => []),
    ]);
    if (found.length >= LIST) return found;
  }
  return similarTracks(seedsOf(state), played);
}

const STEER_AFTER_MS = 900;
let turns = 0;

/**
 * The stream listens to the user too: after a skip or a like other songs come next. Only the very
 * next one stays, because it may already be loaded.
 */
async function steer(): Promise<void> {
  const turn = ++turns;
  await wait(STEER_AFTER_MS);
  const { isStream, queue, index } = usePlayer.getState();
  // Whoever turns over several songs in a row has not finished speaking yet.
  if (!isStream || turn !== turns) return;
  const kept = queue.slice(0, index + 2);
  const found = await streamTracks(kept.slice(-REMEMBERED));
  const now = usePlayer.getState();
  const isSame = now.isStream && now.index === index && now.queue[index]?.id === queue[index]?.id;
  if (isSame && found.length > 0) await replaceRest(index + 2, found);
}

/** Prepares what to play after the last track while that track is still playing. */
async function continueWithSimilar(): Promise<void> {
  const { queue, index, repeat, similarFrom, isStream } = usePlayer.getState();
  const last = queue[queue.length - 1];
  if (!last || last.id === similarTo || repeat === 'all') return;
  if (!isStream && !useSettings.getState().autoplay) return;
  if (index < queue.length - 2) return;
  similarTo = last.id;
  if (looksFor !== last.id) looks = 0;
  looksFor = last.id;
  try {
    const found = isStream
      ? await streamTracks(queue.slice(-REMEMBERED))
      : await songsAfter({ queue, similarFrom });
    const now = usePlayer.getState();
    // The user may have started something else while the search was running.
    if (now.queue[now.queue.length - 1]?.id !== last.id) return;
    if (found.length === 0) throw new Error('Nothing similar');
    await insert(found, now.queue.length, !isStream);
    // The search took longer than the rest of the song.
    if (now.status === 'ended') await skipTo(now.queue.length);
  } catch {
    // Most likely there is no connection right now. Playback itself reports a change only
    // when the next song starts, so come back a little later.
    if (similarTo !== last.id) return;
    similarTo = null;
    const pause = LOOK_AGAIN_AFTER_MS[Math.min(looks++, LOOK_AGAIN_AFTER_MS.length - 1)] ?? 0;
    if (looks > MOST_LOOKS) similarTo = last.id;
    else if (usePlayer.getState().wantsToPlay) void wait(pause).then(continueWithSimilar);
  }
}

/**
 * Asks the player itself how things are. Music may have been started from headphones, and between
 * reports the position is only calculated: after an hour in a pocket the words would be off.
 */
async function catchUp(): Promise<void> {
  const state = await HolyPlayer.getState();
  if (!state?.trackId || usePlayer.getState().queue[state.index]?.id !== state.trackId) return;
  isQueueLoaded = true;
  onState(state);
}

const CHECK_CLOCK_EVERY_MS = 5000;
const CLOCK_ERROR_MS = 90;

/**
 * While the screen is on: sound that has stuttered is late, and the words, which follow a clock of
 * their own, would run ahead of it.
 */
async function checkClock(): Promise<void> {
  const state = await HolyPlayer.getState();
  const shown = usePlayer.getState();
  if (!state?.isPlaying || !shown.isPlaying || state.trackId !== selectTrack(shown)?.id) return;
  const expectedMs = shown.positionMs + state.timestamp - shown.timestamp;
  if (Math.abs(state.positionMs - expectedMs) <= CLOCK_ERROR_MS) return;
  usePlayer.setState({ positionMs: state.positionMs, timestamp: state.timestamp });
}

/** The heart of the notification or of a widget. The app may have been woken just for this. */
async function likeFromOutside(trackId: string, isLiked: boolean): Promise<void> {
  await prepareDatabase();
  const track = usePlayer.getState().queue.find(({ id }) => id === trackId) ?? (await savedTrack(trackId));
  if (!track) return;
  await changeLikes([track], isLiked);
  // The list may have been read from the disk before this change.
  await loadLikes();
}

/** Connects the screen to the player. Called once, when the app starts. */
export function connectPlayer(): void {
  restoreQueue();
  HolyPlayer.addListener('onState', onState);
  HolyPlayer.addListener('onTrackFailed', ({ trackId, code }) => {
    failedId = trackId;
    const track = usePlayer.getState().queue.find((item) => item.id === trackId);
    showToast({
      key: code === 'network' ? silenceKey() : 'error.trackSkipped',
      params: { title: track?.title ?? '' },
    });
  });
  HolyPlayer.addListener('onRepeat', ({ mode }) => {
    usePlayer.setState({ repeat: mode });
    savePosition();
  });
  HolyPlayer.addListener('onLike', ({ trackId, isLiked }) => {
    void likeFromOutside(trackId, isLiked).catch(() => undefined);
  });

  // The heart in the notification and in the widgets follows both the track and the list of likes.
  const syncLike = () => {
    const track = selectTrack(usePlayer.getState());
    const { ids, areKnown } = useLikes.getState();
    if (track && areKnown) void HolyPlayer.setLiked(track.id, ids.has(track.id));
  };
  const countListening = createListeningCounter();
  usePlayer.subscribe((state, before) => {
    const listened = countListening(state, before);
    const isSkipped = listened?.kind === 'skipped';
    // The player itself goes on to the next song when one cannot be played.
    if (listened && !(isSkipped && listened.track.id === failedId)) {
      if (!isSkipped) lastHeard = listened.track;
      addToHistory(listened.track, listened.heardMs, listened.kind)
        .then(() => {
          refreshLibrary('history');
          return isSkipped ? steer() : undefined;
        })
        .catch(() => undefined);
    }
    const track = selectTrack(state);
    if (track?.id !== selectTrack(before)?.id) {
      syncLike();
      if (track && !track.artworkUrl) void provideArtwork(track);
    }
    // A cover was added.
    if (track !== selectTrack(before) && track?.artworkUrl) saveQueue();
  });
  useLikes.subscribe(({ ids }, before) => {
    syncLike();
    const track = selectTrack(usePlayer.getState());
    const isNew = track && before.areKnown && ids.has(track.id) && !before.ids.has(track.id);
    if (isNew) void steer().catch(() => undefined);
  });

  let clock: ReturnType<typeof setInterval> | undefined;
  const watchClock = () => {
    clearInterval(clock);
    const isSeen = AppState.currentState === 'active' && usePlayer.getState().isPlaying;
    clock = isSeen
      ? setInterval(() => void checkClock().catch(() => undefined), CHECK_CLOCK_EVERY_MS)
      : undefined;
  };
  usePlayer.subscribe((state, before) => {
    if (state.isPlaying !== before.isPlaying) watchClock();
  });

  AppState.addEventListener('change', (state) => {
    if (state === 'background') savePosition();
    else if (state === 'active') void catchUp();
    watchClock();
  });
  void catchUp();
}
