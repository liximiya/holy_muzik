import HolyPlayer from 'holy-player';
import { AppState } from 'react-native';

import { watchLibrary } from '@/lib/queryClient';

import { forgetFailure, refreshMixes } from './mixes';

/** The first screen and its music come first. */
const AFTER_START_MS = 7000;
/** While songs are still being added one after another, there is no sense in beginning. */
const AFTER_CHANGE_MS = 15_000;

/** The screen loads what it was waiting for first. */
const AFTER_RETURN_MS = 3000;

/** Keeps the playlists of the day fresh: when the app opens, comes back, or the library has grown. */
export function watchMixes(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const plan = (delayMs: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (AppState.currentState === 'active') void refreshMixes();
    }, delayMs);
  };
  plan(AFTER_START_MS);
  const state = AppState.addEventListener('change', (now) => {
    if (now === 'active') plan(AFTER_START_MS);
  });
  const unwatch = watchLibrary((part) => {
    if (part === 'likes' || part === 'playlists') plan(AFTER_CHANGE_MS);
  });
  const connection = HolyPlayer.addListener('onInternet', () => {
    forgetFailure();
    plan(AFTER_RETURN_MS);
  });
  return () => {
    clearTimeout(timer);
    connection.remove();
    state.remove();
    unwatch();
  };
}
