import { getLocales } from 'expo-localization';
import HolyPlayer from 'holy-player';
import { useCallback } from 'react';

import { device } from '@/lib/device';
import { formatCount } from '@/lib/format';
import { ProviderError } from '@/providers/types';
import { useSettings, type Language } from '@/store/settings';

import { en } from './en';
import { format, forTelevision, type MessageParams } from './format';
import { ru } from './ru';

export type MessageKey = keyof typeof ru;
export type { MessageParams };

/** Languages whose speakers more often read Russian than English. */
const READS_RUSSIAN = ['ru', 'kk', 'be', 'uk', 'ky', 'uz', 'tg', 'tt'];

export function resolveLanguage(language: Language): 'ru' | 'en' {
  if (language !== 'auto') return language;
  return getLocales().some(({ languageCode }) => READS_RUSSIAN.includes(languageCode ?? '')) ? 'ru' : 'en';
}

/** The words about the sync speak of the phone itself, on a television too. */
function say(language: 'ru' | 'en', key: MessageKey, params?: MessageParams): string {
  const message = (language === 'ru' ? ru : en)[key];
  return format(language, device.isTv && !key.startsWith('sync.') ? forTelevision(message) : message, params);
}

export function translate(key: MessageKey, params?: MessageParams): string {
  return say(resolveLanguage(useSettings.getState().language), key, params);
}

export type Translate = (key: MessageKey, params?: MessageParams) => string;

export function useLanguage(): 'ru' | 'en' {
  return resolveLanguage(useSettings((state) => state.language));
}

export function useT(): Translate {
  const language = useLanguage();
  return useCallback((key, params) => say(language, key, params), [language]);
}

/** Files of the phone do not always say who sings. */
export function artistName({ artist }: { artist: string }, t: Translate): string {
  return artist || t('library.unknownArtist');
}

export function listenersText(listeners: number, t: Translate, language: 'ru' | 'en'): string {
  // «1,2 тыс.» goes with the same form as «0».
  const count = listeners < 1000 ? listeners : 0;
  return t('artist.listeners', { count, shown: formatCount(listeners, language) });
}

/** Nobody has answered. That may be one service only, while the connection is all right. */
export function silenceKey(): MessageKey {
  return HolyPlayer.hasInternet() ? 'error.service' : 'error.network';
}

/** What to tell the user about a failure. */
export function errorKey(error: unknown): MessageKey {
  if (!(error instanceof ProviderError)) return 'error.generic';
  switch (error.code) {
    case 'network':
      return silenceKey();
    case 'not_found':
      return 'error.notFound';
    case 'unsupported':
      return 'error.unsupportedLink';
    default:
      return 'error.service';
  }
}
