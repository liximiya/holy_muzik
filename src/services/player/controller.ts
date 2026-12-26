import HolyPlayer, { type PlayerState } from 'holy-player';
import { AppState } from 'react-native';

import { addToHistory } from '@/db/library';
import { artworkAt } from '@/lib/artwork';
import { refreshLibrary } from '@/lib/queryClient';
import { shuffled } from '@/lib/random';
import { showToast } from '@/lib/toast';
import type { Track } from '@/providers/types';
import { PLAYER_COVER_PX, provideArtwork } from '@/services/artwork';
import { streamTracks } from '@/services/stream';
import { useDownloads } from '@/store/downloads';
import { toggleLike, useLikes } from '@/store/likes';
import { currentPosition, selectTrack, usePlayer, type PlayerStore, type RepeatMode } from '@/store/player';
import { openPlayer } from '@/store/playerView';
import { useSettings } from '@/store/settings';
import { readJson, writeJson } from '@/store/storage';

import { createListeningCounter } from './listening';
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
  return cover ?? artworkAt(track.artworkUrl, PLAYER_COVER_PX);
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
}

export async function playTracks(
  tracks: readonly Track[],
  index = 0,
  { title, shuffle = false, isStream = false }: PlayOptions = {},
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
  expect(start, 0, {
    queue,
    originalQueue: shuffle ? [...tracks] : null,
    queueTitle: title ?? null,
    isStream,
    similarFrom: null,
  });
  const isFirst = !isQueueLoaded;
  isQueueLoaded = true;
  saveQueue();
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

type SavedQueue = Pick<PlayerStore, 'queue' | 'originalQueue' | 'queueTitle' | 'isStream'>;

function saveQueue(): void {
  const { queue, originalQueue, queueTitle, isStream } = usePlayer.getState();
  writeJson('player.queue', { queue, originalQueue, queueTitle, isStream } satisfies SavedQueue);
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
}

/** The track whose similar ones have already been looked for. */
let similarTo: string | null = null;
/** The last song that was not skipped: it steers the choice of the next ones. */
let lastHeard: Track | null = null;
const LOOK_AGAIN_AFTER_MS = 20_000;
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

/** Prepares what to play after the last track while that track is still playing. */
async function continueWithSimilar(): Promise<void> {
  const { queue, index, repeat, similarFrom, isStream } = usePlayer.getState();
  const last = queue[queue.length - 1];
  if (!last || last.id === similarTo || repeat === 'all') return;
  if (!isStream && !useSettings.getState().autoplay) return;
  if (index < queue.length - 2) return;
  similarTo = last.id;
  try {
    const played = queue.slice(-REMEMBERED);
    const found = isStream
      ? await streamTracks(played)
      : await similarTracks(seedsOf({ queue, similarFrom }), played);
    const now = usePlayer.getState();
    // The user may have started something else while the search was running.
    if (found.length === 0 || now.queue[now.queue.length - 1]?.id !== last.id) return;
    await insert(found, now.queue.length, !isStream);
    // The search took longer than the rest of the song.
    if (now.status === 'ended') await skipTo(now.queue.length);
  } catch {
    // Most likely there is no connection right now. Playback itself reports a change only
    // when the next song starts, so come back a little later.
    if (similarTo !== last.id) return;
    similarTo = null;
    if (usePlayer.getState().isPlaying) setTimeout(() => void continueWithSimilar(), LOOK_AGAIN_AFTER_MS);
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

/** Connects the screen to the player. Called once, when the app starts. */
export function connectPlayer(): void {
  restoreQueue();
  HolyPlayer.addListener('onState', onState);
  HolyPlayer.addListener('onTrackFailed', ({ trackId, code }) => {
    const track = usePlayer.getState().queue.find((item) => item.id === trackId);
    showToast({
      key: code === 'network' ? 'error.network' : 'error.trackSkipped',
      params: { title: track?.title ?? '' },
    });
  });
  HolyPlayer.addListener('onRepeat', ({ mode }) => {
    usePlayer.setState({ repeat: mode });
    savePosition();
  });
  HolyPlayer.addListener('onLike', () => {
    const track = selectTrack(usePlayer.getState());
    if (track) void toggleLike(track);
  });

  // The heart in the notification follows both the track and the list of likes.
  const syncLike = () => {
    if (!isQueueLoaded) return;
    const track = selectTrack(usePlayer.getState());
    void HolyPlayer.setLiked(track !== undefined && useLikes.getState().ids.has(track.id));
  };
  const countListening = createListeningCounter();
  usePlayer.subscribe((state, before) => {
    const listened = countListening(state, before);
    if (listened) {
      if (listened.kind !== 'skipped') lastHeard = listened.track;
      addToHistory(listened.track, listened.heardMs, listened.kind)
        .then(() => refreshLibrary('history'))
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
  useLikes.subscribe(syncLike);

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
