import { queryOptions, useQuery } from '@tanstack/react-query';
import HolyPlayer from 'holy-player';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { isComputer } from '@/lib/computer';
import { device, VERSION } from '@/lib/device';
import { getJson } from '@/lib/http';
import { queryClient } from '@/lib/queryClient';
import { wait } from '@/lib/wait';
import { useDownloads } from '@/store/downloads';
import { usePlayer } from '@/store/player';
import { usePlayerView } from '@/store/playerView';
import { changeSettings, useSettings } from '@/store/settings';
import { openSheet, useSheet } from '@/store/sheet';

import { useSync } from './sync';
import { isNewer, newestFor, REPOSITORY, type Kind, type Release } from './release';

const RELEASES =
  process.env.EXPO_PUBLIC_RELEASES ??
  REPOSITORY.replace('https://github.com/', 'https://api.github.com/repos/') + '/releases?per_page=20';
const OFTEN = 6 * 60 * 60_000;
const HOUR = 60 * 60_000;
/** The app has been left for good, and not for a moment. On a computer its window is often hidden and it is needed again. */
const LEFT_MS = isComputer ? 10 * 60_000 : 45_000;

const kind: Kind = isComputer ? 'pc' : device.isTv ? 'tv' : 'phone';

const latest = queryOptions({
  queryKey: ['update'],
  queryFn: async ({ signal }) => {
    const release = newestFor(await getJson('app', RELEASES, { signal }), kind, device.processors);
    return release && isNewer(release.version, VERSION) ? release : null;
  },
  staleTime: HOUR / 2,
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

/** The version whose file is already here. */
export const useReady = create<{ version: string | null }>()(() => ({ version: null }));

/** Loads the file without a word. It is checked and stays, so installing it later takes a moment. */
async function loadQuietly({ version, file }: Release): Promise<boolean> {
  if (!file || useProgress.getState().stage !== 'offer' || HolyPlayer.isMetered()) return false;
  try {
    await HolyPlayer.downloadUpdate(file.url, file.sha256);
    useReady.setState({ version });
    return true;
  } catch {
    // No connection, or no room: another time.
    return false;
  }
}

/** Nobody listens, nothing is on its way, and the app is not on the screen. */
function isIdle(): boolean {
  const isLoading = Object.values(useDownloads.getState().items).some(({ status }) => status === 'active');
  const isMoving = Object.values(useSync.getState().stages).some(({ stage }) => /library|songs/.test(stage));
  return AppState.currentState !== 'active' && !usePlayer.getState().isPlaying && !isLoading && !isMoving;
}

/** Puts the new version in the place of this one while nobody looks. */
async function installQuietly({ version, file }: Release): Promise<void> {
  if (!file || useReady.getState().version !== version || !HolyPlayer.updatesQuietly()) return;
  await wait(LEFT_MS);
  if (!isIdle() || !useSettings.getState().autoUpdate) return;
  try {
    HolyPlayer.setQuietUpdate(true);
    const path = await HolyPlayer.downloadUpdate(file.url, file.sha256);
    if (isIdle()) await HolyPlayer.installUpdate(path);
  } catch {
    // Android has refused: then the user is asked when they open the app.
  } finally {
    HolyPlayer.setQuietUpdate(false);
  }
}

/**
 * The app is not in a store, so a few times a day it asks GitHub itself. A new version loads and
 * installs itself while the app is not on the screen. Where Android does not allow that, or the user
 * wants to decide, it is offered when nothing else is going on: never over the player or another sheet.
 */
export function watchForUpdates(): () => void {
  let release: Release | null = null;
  let isOffered = true;
  let isAsking = false;
  let isInstalling = false;
  const install = () => {
    if (!release || isInstalling || AppState.currentState === 'active') return;
    isInstalling = true;
    void installQuietly(release).finally(() => (isInstalling = false));
  };
  const offer = () => {
    const isBusy =
      useSheet.getState().content !== null ||
      usePlayerView.getState().isOpen ||
      AppState.currentState !== 'active';
    if (!release || isOffered || isBusy) return;
    // Music is not interrupted for the sake of a file that can wait.
    if (useSettings.getState().autoUpdate && usePlayer.getState().isPlaying) return;
    isOffered = true;
    openSheet({ kind: 'update', release });
  };
  const ask = async () => {
    const { updatesCheckedAt, skippedVersion, autoUpdate } = useSettings.getState();
    const isEarly = Math.abs(Date.now() - updatesCheckedAt) < (release ? OFTEN : HOUR);
    // It was found but could not be loaded.
    const isWaiting = release && autoUpdate && useReady.getState().version !== release.version;
    if (isAsking || (isEarly && !isWaiting)) return;
    isAsking = true;
    try {
      const found = isEarly ? release : await queryClient.fetchQuery(latest);
      if (!isEarly) changeSettings({ updatesCheckedAt: Date.now() });
      if (!found || (release?.version === found.version && !isWaiting)) return;
      release = found;
      const isHere = autoUpdate && (await loadQuietly(found));
      const comesByItself = isHere && HolyPlayer.updatesQuietly();
      isOffered = comesByItself || found.version === skippedVersion || (autoUpdate && !isHere);
      offer();
      install();
    } catch {
      // No connection, or the repository is closed: next time.
    } finally {
      isAsking = false;
    }
  };
  // The first screen comes first.
  const start = setTimeout(() => void ask(), 5000);
  const clock = setInterval(() => {
    void ask();
    install();
  }, HOUR / 2);
  const state = AppState.addEventListener('change', () => {
    offer();
    void ask();
    install();
  });
  const sheet = useSheet.subscribe(offer);
  const player = usePlayerView.subscribe(offer);
  return () => {
    clearTimeout(start);
    clearInterval(clock);
    state.remove();
    sheet();
    player();
  };
}
