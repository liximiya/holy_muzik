import { queryOptions, useQuery } from '@tanstack/react-query';
import HolyPlayer from 'holy-player';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { device, VERSION } from '@/lib/device';
import { getJson } from '@/lib/http';
import { queryClient } from '@/lib/queryClient';
import { usePlayerView } from '@/store/playerView';
import { changeSettings, useSettings } from '@/store/settings';
import { openSheet, useSheet } from '@/store/sheet';

import { isNewer, readRelease, REPOSITORY, type Release } from './release';

const LATEST =
  process.env.EXPO_PUBLIC_RELEASES ??
  REPOSITORY.replace('https://github.com/', 'https://api.github.com/repos/') + '/releases/latest';
const HALF_A_DAY = 12 * 60 * 60_000;

const latest = queryOptions({
  queryKey: ['update'],
  queryFn: async ({ signal }) => {
    const release = readRelease(await getJson('app', LATEST, { signal }), device.processors);
    return release && isNewer(release.version, VERSION) ? release : null;
  },
  staleTime: HALF_A_DAY,
  retry: false,
});

/** The new version, if there is one. */
export function useUpdate(): Release | null {
  return useQuery(latest).data ?? null;
}

interface Progress {
  stage: 'offer' | 'loading' | 'installing' | 'failed';
  /** 0…1 */
  part: number;
}

/** How far the update is. It goes on while the user does something else in the app. */
export const useProgress = create<Progress>()(() => ({ stage: 'offer', part: 0 }));

export async function startUpdate({ file }: Release): Promise<void> {
  if (!file || useProgress.getState().stage === 'loading') return;
  useProgress.setState({ stage: 'loading', part: 0 });
  const progress = HolyPlayer.addListener('onUpdate', ({ part }) => useProgress.setState({ part }));
  try {
    const path = await HolyPlayer.downloadUpdate(file.url, file.sha256);
    if (useProgress.getState().stage !== 'loading') return;
    useProgress.setState({ stage: 'installing', part: 1 });
    await onScreen();
    if (useProgress.getState().stage !== 'installing') return;
    // Android asks for the last word in its own window. After a no all this can be repeated.
    const isAgreed = await Promise.race([HolyPlayer.installUpdate(path), isBack()]);
    if (!isAgreed) useProgress.setState({ stage: 'offer', part: 0 });
  } catch {
    // Cancelled by the user, or there is no connection, or no room.
    if (useProgress.getState().stage !== 'offer') useProgress.setState({ stage: 'failed', part: 0 });
  } finally {
    progress.remove();
  }
}

/** The window of Android opens only over the app itself, and the user may be somewhere else by now. */
function onScreen(): Promise<void> {
  if (AppState.currentState === 'active') return Promise.resolve();
  return new Promise((resolve) => {
    const watch = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      watch.remove();
      resolve();
    });
  });
}

/** Some versions of Android do not tell that the user has closed its window without an answer. */
function isBack(): Promise<false> {
  return new Promise((resolve) => {
    const watch = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      watch.remove();
      resolve(false);
    });
  });
}

export function cancelUpdate(): void {
  useProgress.setState({ stage: 'offer', part: 0 });
  HolyPlayer.cancelUpdate();
}

/** The user does not want this version: nobody will remind of it, it stays in the settings. */
export function skipUpdate({ version }: Release): void {
  changeSettings({ skippedVersion: version });
}

/**
 * The app is not in a store, so once in half a day it asks GitHub itself. The offer appears only
 * when nothing else is going on: never over the player or another sheet.
 */
export function watchForUpdates(): () => void {
  let release: Release | null = null;
  const offer = () => {
    const isBusy =
      useSheet.getState().content !== null ||
      usePlayerView.getState().isOpen ||
      AppState.currentState !== 'active';
    if (!release || isBusy) return;
    const found = release;
    release = null;
    openSheet({ kind: 'update', release: found });
  };
  const ask = async () => {
    const { updatesCheckedAt, skippedVersion } = useSettings.getState();
    if (AppState.currentState !== 'active' || Math.abs(Date.now() - updatesCheckedAt) < HALF_A_DAY) return;
    try {
      const found = await queryClient.fetchQuery(latest);
      changeSettings({ updatesCheckedAt: Date.now() });
      if (found?.file && found.version !== skippedVersion) release = found;
      offer();
    } catch {
      // No connection, or the repository is closed: next time.
    }
  };
  // The first screen comes first.
  const start = setTimeout(() => void ask(), 5000);
  const state = AppState.addEventListener('change', () => {
    offer();
    void ask();
  });
  const sheet = useSheet.subscribe(offer);
  const player = usePlayerView.subscribe(offer);
  return () => {
    clearTimeout(start);
    state.remove();
    sheet();
    player();
  };
}
