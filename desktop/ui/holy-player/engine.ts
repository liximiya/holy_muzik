import type { PlayerState, PlayerTrack } from '../../../modules/holy-player';

import { readJson, writeJson } from '../storage';
import { holy } from '../bridge';
import { playerCover } from '@/services/artwork';

import { Deck, DeckError } from './deck';
import { emit } from './events';
import { askEarly, markFailed, ResolveError } from './resolve';
import { setLoudness } from './sound';

/** The player itself, as `Engine.kt` is on a phone. */
const FADE_MS = 6000;
const MAX_ATTEMPTS = 6;
const MAX_SKIPPED = 4;
/** The next song is made ready as soon as this one has settled, so that "next" is heard at once. */
const SETTLED_S = 1;
/** "Back" begins the song anew if more than this has been heard. */
const BEGINNING_S = 3;

type Repeat = 'off' | 'one' | 'all';

let queue: PlayerTrack[] = [];
let index = -1;
let wantsToPlay = false;
let status: PlayerState['status'] = 'idle';
let repeat: Repeat = 'off';
let isLevelling = readJson<boolean>('pc.levelling') ?? true;
let volume = readJson<number>('pc.volume') ?? 0.8;
let fade = 1;
let sleepAt = 0;
let sleepsAtEnd = false;
let sleepTimer: ReturnType<typeof setTimeout> | undefined;
/** Where a song begins that has not been loaded yet. */
let startMs = 0;
let skippedInRow = 0;
const failures = new Map<string, number>();
/** How many times a song has failed before its turn. */
const triedAhead = new Map<string, number>();

/** The next song at the time when the address of the one after it was asked for. */
let earlyFor: string | null = null;

let decks: [Deck, Deck] | null = null;

/** The first is heard, the second waits. */
function pair(): [Deck, Deck] {
  if (!decks) {
    decks = [new Deck(onFailure), new Deck(onFailure)];
    decks.forEach(follow);
    loud();
  }
  return decks;
}

const current = () => queue[index];
const isHeard = (deck: Deck) => decks?.[0] === deck;

function follow(deck: Deck) {
  const { audio } = deck;
  const say = (next?: PlayerState['status']) => () => {
    if (!isHeard(deck) || !deck.track) return;
    if (next && status !== 'offline') status = next;
    tell();
  };
  audio.addEventListener('playing', () => {
    if (!isHeard(deck)) return;
    status = 'ready';
    skippedInRow = 0;
    if (deck.track) failures.delete(deck.track.id);
    tell();
  });
  audio.addEventListener('canplay', say('ready'));
  audio.addEventListener('waiting', say('buffering'));
  audio.addEventListener('seeked', say());
  audio.addEventListener('durationchange', say());
  audio.addEventListener('ended', () => isHeard(deck) && onEnded());
  audio.addEventListener('timeupdate', () => isHeard(deck) && lookAhead());
}

// region Order

function following(isByItself: boolean): number {
  if (isByItself && repeat === 'one') return index;
  if (index + 1 < queue.length) return index + 1;
  return repeat === 'all' && queue.length > 0 ? 0 : -1;
}

function lookAhead() {
  const [heard, spare] = pair();
  const next = queue[following(true)];
  const { duration, currentTime, readyState } = heard.audio;
  const isSettled = readyState >= 4 && (currentTime > SETTLED_S || duration - currentTime < 30);
  if (!next || repeat === 'one' || !isSettled) return;
  if (spare.track?.id === next.id) {
    // Somebody who skips several songs in a row does not wait for the third one either.
    const afterNext = queue[index + 2];
    if (spare.isReady && earlyFor !== next.id) {
      earlyFor = next.id;
      if (afterNext && !afterNext.id.startsWith('local:')) askEarly(afterNext);
    }
    return;
  }
  // It has not opened twice. The next attempt is made when its turn comes.
  if ((triedAhead.get(next.id) ?? 0) >= 2) return;
  void spare.load(next).then((isReady) => isReady && isHeard(spare) && start(spare));
}

function onEnded() {
  if (sleepsAtEnd) {
    sleepsAtEnd = false;
    wantsToPlay = false;
    tell();
    return;
  }
  const next = following(true);
  if (next < 0) {
    status = 'ended';
    tell();
  } else if (next === index) {
    pair()[0].audio.currentTime = 0;
    begin();
  } else {
    go(next);
  }
}

/** To another song of the queue. */
function go(next: number, positionMs = 0) {
  index = next;
  startMs = positionMs;
  const track = current();
  const [heard, spare] = pair();
  if (track && spare.track?.id === track.id && positionMs === 0) {
    decks = [spare, heard];
    heard.clear();
    status = spare.isReady && spare.audio.readyState >= 3 ? 'ready' : 'buffering';
    loud();
    if (wantsToPlay && spare.isReady) spare.play();
  } else {
    spare.clear();
    prepare();
  }
  tell();
}

/** Loads the song that is to be heard. */
function prepare() {
  const track = current();
  const [heard] = pair();
  if (!track) return heard.clear();
  status = 'buffering';
  void heard.load(track, startMs).then((isReady) => {
    if (isReady && isHeard(heard)) start(heard);
  });
}

/** Its turn may have come while it was still loading. */
function start(deck: Deck) {
  const { audio } = deck;
  if (startMs > 0 && Math.abs(audio.currentTime * 1000 - startMs) > 500) audio.currentTime = startMs / 1000;
  startMs = 0;
  loud();
  if (wantsToPlay) deck.play();
  tell();
}

/** Lets the song go on, whatever has kept it. */
function begin() {
  const [heard] = pair();
  stopWaiting();
  if (heard.track?.id !== current()?.id || heard.audio.error) prepare();
  else if (heard.isReady) heard.play();
}

// endregion

// region Trouble

function onFailure(deck: Deck, error: Error) {
  const track = deck.track;
  if (!track) return;
  const isConnection = error instanceof ResolveError ? error.code === 'network' : true;
  if (!isHeard(deck)) {
    // The song before it is still playing, and there is time to look for another stream.
    if (error instanceof DeckError) markFailed(track.id);
    triedAhead.set(track.id, (triedAhead.get(track.id) ?? 0) + 1);
    deck.clear();
    return;
  }
  const placeMs = deck.audio.currentTime * 1000 || startMs;
  if (isConnection && !navigator.onLine) {
    startMs = placeMs;
    deck.clear();
    status = 'offline';
    tell();
    return;
  }
  if (error instanceof ResolveError) return skip(track.id, error.code, error.message);
  const attempts = (failures.get(track.id) ?? 0) + 1;
  failures.set(track.id, attempts);
  markFailed(track.id);
  if (attempts > MAX_ATTEMPTS) return skip(track.id, 'unavailable', error.message);
  startMs = placeMs;
  prepare();
}

/** On to the next one, but not through the whole queue if everything fails. */
function skip(trackId: string, code: string, message: string) {
  emit('onTrackFailed', { trackId, code, message });
  failures.delete(trackId);
  skippedInRow++;
  if (wantsToPlay && skippedInRow <= MAX_SKIPPED && index + 1 < queue.length) return go(index + 1);
  wantsToPlay = false;
  status = 'idle';
  pair()[0].clear();
  tell();
}

function stopWaiting() {
  if (status === 'offline') status = 'buffering';
}

window.addEventListener('online', () => {
  // A moment for the connection to settle.
  setTimeout(() => {
    if (navigator.onLine) emit('onInternet');
    if (status !== 'offline') return;
    status = 'buffering';
    prepare();
    tell();
  }, 800);
});

// endregion

// region Commands

export function setQueue(tracks: PlayerTrack[], at: number, positionMs: number, play: boolean) {
  failures.clear();
  triedAhead.clear();
  skippedInRow = 0;
  queue = tracks;
  wantsToPlay = play && tracks.length > 0;
  fade = 1;
  if (tracks.length === 0) {
    index = -1;
    decks?.forEach((deck) => deck.clear());
    status = 'idle';
    return tell();
  }
  index = at;
  startMs = positionMs;
  if (play) return go(at, positionMs);
  // Nothing is loaded until it is needed: the queue of last time may never be played.
  decks?.forEach((deck) => deck.clear());
  status = 'idle';
  tell();
}

export function reorder(tracks: PlayerTrack[], at: number) {
  if (queue.length === 0 || tracks[at]?.id !== current()?.id) return setQueue(tracks, at, 0, wantsToPlay);
  queue = tracks;
  index = at;
  changed();
}

export function insert(tracks: PlayerTrack[], at: number) {
  if (queue.length === 0) return setQueue(tracks, 0, 0, false);
  const place = Math.min(at, queue.length);
  queue = [...queue.slice(0, place), ...tracks, ...queue.slice(place)];
  if (place <= index) index += tracks.length;
  changed();
}

export function remove(at: number) {
  if (at < 0 || at >= queue.length) return;
  const wasCurrent = at === index;
  queue = queue.filter((_, place) => place !== at);
  if (queue.length === 0) return setQueue([], 0, 0, false);
  if (at < index) index--;
  if (!wasCurrent) return changed();
  const isLast = index >= queue.length;
  if (isLast) wantsToPlay = false;
  go(isLast ? queue.length - 1 : index);
}

export function move(from: number, to: number) {
  const track = queue[from];
  if (!track) return;
  const rest = queue.filter((_, place) => place !== from);
  rest.splice(to, 0, track);
  if (from === index) index = to;
  else if (from < index && to >= index) index--;
  else if (from > index && to <= index) index++;
  queue = rest;
  changed();
}

/** Another song may come next now. */
function changed() {
  const spare = decks?.[1];
  if (spare?.track && spare.track.id !== queue[following(true)]?.id) spare.clear();
  tell();
}

export function play() {
  if (queue.length === 0) return;
  const [heard] = pair();
  const wasOver = heard.audio.ended && heard.track?.id === current()?.id;
  wantsToPlay = true;
  fade = 1;
  loud();
  if (wasOver && status !== 'ended' && following(false) >= 0) return go(following(false));
  if (wasOver) heard.audio.currentTime = 0;
  begin();
  tell();
}

export function pause() {
  wantsToPlay = false;
  decks?.[0].audio.pause();
  tell();
}

export function skipTo(at: number) {
  if (!queue[at]) return;
  skippedInRow = 0;
  wantsToPlay = true;
  fade = 1;
  go(at);
}

export function next() {
  const at = following(false);
  if (at < 0) return;
  skippedInRow = 0;
  go(at);
}

export function previous() {
  skippedInRow = 0;
  if (positionS() > BEGINNING_S || index <= 0) seekTo(0);
  else go(index - 1);
}

export function seekTo(positionMs: number) {
  const heard = decks?.[0];
  if (heard?.isReady && heard.track?.id === current()?.id) {
    heard.audio.currentTime = positionMs / 1000;
    if (status === 'ended') {
      status = 'ready';
      if (wantsToPlay) heard.play();
    }
  } else {
    startMs = positionMs;
  }
  tell();
}

export function setRepeat(mode: Repeat) {
  repeat = mode;
  changed();
}

export function describe(tracks: PlayerTrack[]) {
  const known = new Map(tracks.map((track) => [track.id, track]));
  queue = queue.map((track) => known.get(track.id) ?? track);
  announce();
}

export function setCover(trackId: string, cover: string) {
  queue = queue.map((track) => (track.id === trackId && !track.cover ? { ...track, cover } : track));
  announce();
}

export function setLevelling(value: boolean) {
  isLevelling = value;
  writeJson('pc.levelling', value);
  loud();
}

export const getVolume = () => volume;

export function setVolume(value: number) {
  volume = Math.min(1, Math.max(0, value));
  writeJson('pc.volume', volume);
  loud();
  emit('onVolume', { volume });
}

export function setSleepTimer(delayMs: number, atEndOfTrack: boolean) {
  clearTimeout(sleepTimer);
  sleepsAtEnd = atEndOfTrack;
  sleepAt = delayMs > 0 ? Date.now() + delayMs : 0;
  fade = 1;
  loud();
  if (delayMs > 0) sleepTimer = setTimeout(fallAsleep, Math.max(0, delayMs - FADE_MS));
  tell();
}

function fallAsleep() {
  const left = sleepAt - Date.now();
  if (left > 0 && wantsToPlay) {
    fade = Math.min(1, left / FADE_MS);
    loud();
    sleepTimer = setTimeout(fallAsleep, 200);
    return;
  }
  sleepAt = 0;
  pause();
  fade = 1;
  loud();
}

function loud() {
  // The ear hears the difference between quiet and very quiet better than between loud and very loud.
  setLoudness(volume * volume * fade);
  decks?.forEach((deck) => deck.setGain(isLevelling));
}

// endregion

const positionS = () => {
  const heard = decks?.[0];
  return heard?.isReady && heard.track?.id === current()?.id ? heard.audio.currentTime : startMs / 1000;
};

export const hasQueue = () => queue.length > 0;

export function state(): PlayerState {
  const heard = decks?.[0];
  const isLoaded = heard?.track?.id === current()?.id;
  const seconds = isLoaded ? (heard?.audio.duration ?? 0) : 0;
  return {
    trackId: current()?.id ?? null,
    index: current() ? index : -1,
    isPlaying: Boolean(wantsToPlay && status === 'ready' && isLoaded && heard && !heard.audio.paused),
    wantsToPlay,
    status,
    positionMs: positionS() * 1000,
    durationMs: Number.isFinite(seconds) ? seconds * 1000 : 0,
    timestamp: Date.now(),
    sleepAt,
    sleepsAtEnd,
  };
}

let isTelling = false;
/** Several things change at once, and the app hears about them once. */
function tell() {
  if (isTelling) return;
  isTelling = true;
  queueMicrotask(() => {
    isTelling = false;
    emit('onState', state());
    announce();
  });
}

// region The panel of Windows

let announced = '';

function webCoverOf(track: PlayerTrack | undefined): string {
  const { cover, artworkUrl } = (track ?? {}) as { cover?: string; artworkUrl?: string };
  return [cover, playerCover(artworkUrl)].find((url) => url?.startsWith('https:')) ?? '';
}

function announce() {
  const session = navigator.mediaSession;
  const track = current();
  const { isPlaying, durationMs, positionMs } = state();
  session.playbackState = track ? (wantsToPlay ? 'playing' : 'paused') : 'none';
  if (track && durationMs > 0 && positionMs <= durationMs) {
    session.setPositionState({ duration: durationMs / 1000, position: positionMs / 1000, playbackRate: 1 });
  }
  holy.tell('player:shown', {
    title: track?.title ?? '',
    artist: track?.artist ?? '',
    isPlaying: isPlaying || wantsToPlay,
    part: durationMs > 0 ? positionMs / durationMs : 0,
    // For others the cover on the disk of this computer is of no use.
    cover: webCoverOf(track),
    positionMs,
    durationMs: durationMs || (track?.durationMs ?? 0),
  });
  const name = JSON.stringify([track?.id, track?.title, track?.artist, track?.cover]);
  if (name === announced) return;
  announced = name;
  if (!track) return void (session.metadata = null);
  const { title, artist, album = '', cover } = track;
  session.metadata = new MediaMetadata({
    title,
    artist,
    album,
    artwork: /^https:/.test(cover ?? '') ? [{ src: cover! }] : [],
  });
  // Windows cannot open the addresses of the app itself.
  if (cover?.startsWith('holy-file:')) {
    void fetch(cover)
      .then((answer) => answer.blob())
      .then((blob) => {
        if (announced !== name) return;
        session.metadata = new MediaMetadata({
          title,
          artist,
          album,
          artwork: [{ src: URL.createObjectURL(blob) }],
        });
      })
      .catch(() => undefined);
  }
}

navigator.mediaSession.setActionHandler('play', play);
navigator.mediaSession.setActionHandler('pause', pause);
navigator.mediaSession.setActionHandler('stop', pause);
navigator.mediaSession.setActionHandler('nexttrack', next);
navigator.mediaSession.setActionHandler('previoustrack', previous);
navigator.mediaSession.setActionHandler('seekto', ({ seekTime }) => seekTo((seekTime ?? 0) * 1000));

// endregion
