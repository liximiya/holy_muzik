import { getLocales } from 'expo-localization';
import { useCallback } from 'react';

import { ProviderError } from '@/providers/types';
import { useSettings, type Language } from '@/store/settings';

import { en } from './en';
import { format, type MessageParams } from './format';
import { ru } from './ru';

export type MessageKey = keyof typeof ru;
export type { MessageParams };

/** Languages whose speakers more often read Russian than English. */
const READS_RUSSIAN = ['ru', 'kk', 'be', 'uk', 'ky', 'uz', 'tg', 'tt'];

export function resolveLanguage(language: Language): 'ru' | 'en' {
  if (language !== 'auto') return language;
  return getLocales().some(({ languageCode }) => READS_RUSSIAN.includes(languageCode ?? '')) ? 'ru' : 'en';
}

export function translate(key: MessageKey, params?: MessageParams): string {
  const language = resolveLanguage(useSettings.getState().language);
  return format(language, (language === 'ru' ? ru : en)[key], params);
}

export type Translate = (key: MessageKey, params?: MessageParams) => string;

export function useLanguage(): 'ru' | 'en' {
  return resolveLanguage(useSettings((state) => state.language));
}

export function useT(): Translate {
  const language = useLanguage();
  return useCallback(
    (key, params) => format(language, (language === 'ru' ? ru : en)[key], params),
    [language],
  );
}

/** What to tell the user about a failure. */
/** Files of the phone do not always say who sings. */
export function artistName({ artist }: { artist: string }, t: Translate): string {
  return artist || t('library.unknownArtist');
}

export function errorKey(error: unknown): MessageKey {
  if (!(error instanceof ProviderError)) return 'error.generic';
  switch (error.code) {
    case 'network':
      return 'error.network';
    case 'not_found':
      return 'error.notFound';
    case 'unsupported':
      return 'error.unsupportedLink';
    default:
      return 'error.service';
  }
}
