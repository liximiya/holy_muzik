import { en as phone } from '@/i18n/en';

/** Words that speak of a phone, for a computer. */
export const en: typeof phone = {
  ...phone,
  'library.phoneAsk': 'Music on this computer',
  'library.phoneSettings': 'Open settings',
  'library.phoneEmpty': 'No music on this computer',
  'library.phoneEmptyHint': 'Drop songs on the window, or add their folder in settings.',
  'hidden.emptyHint': 'Songs of this computer you remove from the app are kept here.',
  'settings.equalizer': 'Equalizer',
  'settings.glassHint': 'Choose light if the app is slow',
  'source.local': 'On this computer',
  'toast.offline': 'No internet: playing songs from the computer',
};
