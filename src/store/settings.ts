import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { Quality, SourceId } from '@/providers/types';

import { persistentStorage } from './storage';

export type Language = 'auto' | 'ru' | 'en';
/** `auto` picks real blur only for phones that can afford it. */
export type GlassMode = 'auto' | 'real' | 'light';

export interface Settings {
  language: Language;
  wifiQuality: Quality;
  mobileQuality: Quality;
  downloadQuality: Quality;
  wifiOnlyDownloads: boolean;
  /** Makes loud tracks as loud as the rest. */
  levelling: boolean;
  cacheMb: number;
  glass: GlassMode;
  /** The sign opens its wings when the app is opened. */
  intro: boolean;
  /** How many times in a row this phone did not keep up with real glass, and in which version of the app. */
  heavy: { version: string; times: number };
  /** Keep playing similar tracks when the queue ends. */
  autoplay: boolean;
  disabledSources: SourceId[];
  /** New versions are loaded and installed by themselves. */
  autoUpdate: boolean;
  /** When GitHub was last asked for a new version, and the version the user did not want. */
  updatesCheckedAt: number;
  skippedVersion: string;
}

const defaults: Settings = {
  language: 'auto',
  wifiQuality: 'high',
  mobileQuality: 'high',
  downloadQuality: 'high',
  wifiOnlyDownloads: false,
  levelling: true,
  cacheMb: 512,
  glass: 'auto',
  intro: true,
  heavy: { version: '', times: 0 },
  autoplay: true,
  disabledSources: [],
  autoUpdate: true,
  updatesCheckedAt: 0,
  skippedVersion: '',
};

export const useSettings = create<Settings>()(
  persist(() => defaults, {
    name: 'settings',
    storage: createJSONStorage(() => persistentStorage),
  }),
);

export function changeSettings(change: Partial<Settings>): void {
  useSettings.setState(change);
}

export function isSourceEnabled(source: SourceId): boolean {
  return !useSettings.getState().disabledSources.includes(source);
}
