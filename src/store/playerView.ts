import { makeMutable, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { create } from 'zustand';

import { motion } from '@/theme';

export type PlayerPage = 'cover' | 'lyrics' | 'queue';

/** 0 = the song in the dock, 1 = full screen, in between = under the finger. */
export const openness = makeMutable(0);

/** 0 = the cover, 1 = the lyrics or the queue, in between = under the finger. */
export const depth = makeMutable(0);

/**
 * The middle of the line being sung on the page with the words, from the top of the screen; 0 while
 * that page is not ready. The glass of the main page sends its line exactly there.
 */
export const sungAt = makeMutable(0);

interface PlayerView {
  /** True from the first pixel of opening to the last pixel of closing. */
  isVisible: boolean;
  isOpen: boolean;
  page: PlayerPage;
  /** The page behind the cover: it is there while it can be seen, and no longer. */
  behind: 'lyrics' | 'queue' | null;
}

export const usePlayerView = create<PlayerView>()(() => ({
  isVisible: false,
  isOpen: false,
  page: 'cover',
  behind: null,
}));

export function showPlayer(): void {
  if (!usePlayerView.getState().isVisible) usePlayerView.setState({ isVisible: true });
}

export function setOpen(isOpen: boolean): void {
  usePlayerView.setState({ isOpen });
}

function settled(isOpen: boolean): void {
  if (isOpen) {
    usePlayerView.setState({ isVisible: true });
  } else {
    usePlayerView.setState({ isVisible: false, isOpen: false, page: 'cover', behind: null });
    depth.set(0);
  }
}

/** Lets the player go: it flies to the end with the speed the finger gave it. */
export function releasePlayer(isOpen: boolean, velocity = 0): void {
  'worklet';
  // Opening it goes slightly too far, and the cover settles like something that has weight. Closing
  // it must land exactly on the dock.
  const spring = isOpen ? motion.open : motion.sheet;
  openness.set(
    withSpring(isOpen ? 1 : 0, { ...spring, velocity, overshootClamping: !isOpen }, (isFinished) => {
      if (isFinished) scheduleOnRN(settled, isOpen);
    }),
  );
}

export function openPlayer(page: PlayerPage = 'cover'): void {
  usePlayerView.setState({ isVisible: true, isOpen: true, page, behind: page === 'cover' ? null : page });
  depth.set(page === 'cover' ? 0 : 1);
  releasePlayer(true);
}

export function closePlayer(): void {
  setOpen(false);
  releasePlayer(false);
}

function pageSettled(isDeep: boolean): void {
  if (!isDeep && usePlayerView.getState().page === 'cover') usePlayerView.setState({ behind: null });
}

export function releasePage(isDeep: boolean, velocity = 0): void {
  'worklet';
  depth.set(
    withSpring(isDeep ? 1 : 0, { ...motion.words, velocity, overshootClamping: true }, (isFinished) => {
      if (isFinished) scheduleOnRN(pageSettled, isDeep);
    }),
  );
}

/** In two columns nothing lies behind the cover. When the phone is upright again, what was open there is open here. */
export function settlePage(): void {
  const { page } = usePlayerView.getState();
  usePlayerView.setState({ behind: page === 'cover' ? null : page });
  depth.set(page === 'cover' ? 0 : 1);
}

/** The finger has started to pull the lyrics up: they must already be there. */
export function showLyrics(): void {
  if (usePlayerView.getState().behind === null) usePlayerView.setState({ behind: 'lyrics' });
}

export function setDeep(isDeep: boolean): void {
  usePlayerView.setState(({ behind }) => ({ page: isDeep ? (behind ?? 'lyrics') : 'cover' }));
}

export function setPlayerPage(page: PlayerPage): void {
  usePlayerView.setState(page === 'cover' ? { page } : { page, behind: page });
  releasePage(page !== 'cover');
}
