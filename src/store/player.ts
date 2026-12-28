import type { PlayerState } from 'holy-player';
import { create } from 'zustand';

import type { SourceId, Track } from '@/providers/types';

export type RepeatMode = 'off' | 'all' | 'one';

export interface PlayerStore {
  queue: Track[];
  index: number;
  /** The order before shuffling, to be able to return to it. */
  originalQueue: Track[] | null;
  /** Name of the playlist or album being played. */
  queueTitle: string | null;
  /** Endless music to the user's taste: it has no end and nobody has chosen its songs. */
  isStream: boolean;
  /** A list the app has put together: what is heard there says less about the user than their own choice. */
  isOffered: boolean;
  /** Tracks from this position on were added by the app, not by the user. */
  similarFrom: number | null;
  repeat: RepeatMode;

  isPlaying: boolean;
  wantsToPlay: boolean;
  status: PlayerState['status'];
  /** The position at the moment `timestamp`. Use `usePosition` to show it. */
  positionMs: number;
  timestamp: number;
  durationMs: number;
  sleepAt: number;
  sleepsAtEnd: boolean;
  /** Which service the sound of the current track comes from. */
  playingFrom: SourceId | null;
}

export const usePlayer = create<PlayerStore>()(() => ({
  queue: [],
  index: 0,
  originalQueue: null,
  queueTitle: null,
  isStream: false,
  isOffered: false,
  similarFrom: null,
  repeat: 'off',
  isPlaying: false,
  wantsToPlay: false,
  status: 'idle',
  positionMs: 0,
  timestamp: 0,
  durationMs: 0,
  sleepAt: 0,
  sleepsAtEnd: false,
  playingFrom: null,
}));

export const selectTrack = (state: PlayerStore): Track | undefined => state.queue[state.index];

/** The music will go on by itself as soon as there is a connection. */
export const selectIsOffline = (state: PlayerStore): boolean =>
  state.status === 'offline' && state.wantsToPlay;

/**
 * True while this very list plays. Its name is not enough, because two playlists may share it.
 * When the list has ended and similar songs go on, its button starts it again.
 */
export function useIsListPlaying(title: string, tracks?: readonly Track[]): boolean {
  return usePlayer((state) => {
    if (!state.wantsToPlay || state.queueTitle !== title) return false;
    const current = selectTrack(state)?.id;
    return !tracks || tracks.some((track) => track.id === current);
  });
}

/** True while the songs of this very list go in a random order, on a pause too. */
export function useIsListShuffled(title: string, tracks: readonly Track[]): boolean {
  return usePlayer((state) => {
    if (state.originalQueue === null || state.queueTitle !== title) return false;
    const current = selectTrack(state)?.id;
    return tracks.some((track) => track.id === current);
  });
}

/** Adds a cover found later than the song was queued. */
export function showArtwork(trackId: string, artworkUrl: string): void {
  const add = (tracks: Track[]) =>
    tracks.map((track) => (track.id === trackId && !track.artworkUrl ? { ...track, artworkUrl } : track));
  usePlayer.setState(({ queue, originalQueue }) =>
    queue.some((track) => track.id === trackId && !track.artworkUrl)
      ? { queue: add(queue), originalQueue: originalQueue && add(originalQueue) }
      : {},
  );
}

export function useCurrentTrack(): Track | undefined {
  return usePlayer(selectTrack);
}

/** The player reports its position only when something changes; in between it is calculated. */
export function currentPosition(state: PlayerStore = usePlayer.getState()): number {
  const elapsed = state.isPlaying ? Date.now() - state.timestamp : 0;
  const position = Math.max(0, state.positionMs + elapsed);
  return state.durationMs > 0 ? Math.min(position, state.durationMs) : position;
}
