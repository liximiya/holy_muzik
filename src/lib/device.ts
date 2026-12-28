import Constants from 'expo-constants';
import HolyPlayer from 'holy-player';
import { Platform } from 'react-native';

import { useSettings, type Settings } from '@/store/settings';

export const device = HolyPlayer.getDevice();

export const VERSION = device.version ?? Constants.expoConfig?.version ?? '0.0.0';

/** Links and passwords are not for a remote: from other players music is brought over only to a phone. */
export const canImport = !device.isTv;

/** It shares a computer with other programs: how fast it draws says nothing about a phone. */
export const isEmulator =
  Platform.OS === 'android' && /sdk_|emulator|generic/.test(Platform.constants.Fingerprint);

/** After so many times in a row real glass is not tried again until the next version of the app. */
const TIMES = 3;

export function isGlassTooHeavy({ heavy }: Pick<Settings, 'heavy'>): boolean {
  return heavy.version === VERSION && heavy.times >= TIMES;
}

/** Can afford light calculated for every frame and real blur, without getting warm. */
export const isStrongPhone =
  !device.isLowRam &&
  !device.isPowerSaving &&
  device.ramMb >= 5500 &&
  !isGlassTooHeavy(useSettings.getState());
