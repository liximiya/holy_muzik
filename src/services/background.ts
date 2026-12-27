import HolyPlayer from 'holy-player';
import { AppState } from 'react-native';
import { scheduleOnUI } from 'react-native-worklets';

import { prepareDatabase } from '@/db/client';
import { local } from '@/providers/registry';
import { loadLikes } from '@/store/likes';
import { useSettings, type Settings } from '@/store/settings';

import { followDownloads } from './downloads';
import { followLyrics } from './lyrics/follow';
import { connectPlayer } from './player/controller';
import { installNative } from './player/native';
import { answerPlayer } from './player/resolver';
import { phoneTracks } from './phoneMusic';

/**
 * Everything that must work without a single screen: music started from headphones and
 * downloads continued by the system load only this file.
 */
installNative();
answerPlayer();
connectPlayer();
followDownloads();
followLyrics();
local.load = phoneTracks;
void prepareDatabase()
  .then(loadLikes)
  .catch(() => undefined);

// The native player keeps its own copy of these settings, so only changes are sent.
const forPlayer = ({ levelling, cacheMb, wifiOnlyDownloads }: Settings) => ({
  levelling,
  cacheBytes: cacheMb * 1024 * 1024,
  wifiOnlyDownloads,
});
useSettings.subscribe((state, before) => {
  const options = forPlayer(state);
  if (JSON.stringify(options) !== JSON.stringify(forPlayer(before))) void HolyPlayer.configure(options);
});

// While music plays, Android does not ask a hidden app to clean up, and what the screens left
// behind would stay in memory for hours. On a weak phone the biggest app is the first to be closed.
// The animations run in an engine of their own, with a memory of its own.
function cleanUp(): void {
  'worklet';
  (globalThis as { gc?: () => void }).gc?.();
}
AppState.addEventListener('change', (state) => {
  if (state !== 'background') return;
  cleanUp();
  scheduleOnUI(cleanUp);
});
