import { create } from 'zustand';

interface Shell {
  /** What lies over all the pages. */
  panel: 'keys' | 'equalizer' | null;
  isMini: boolean;
  /** The volume has just been changed with the keys: it is shown for a moment. */
  loudness: { value: number; id: number } | null;
  isDropping: boolean;
  /** The words are put away, and the cover stands alone. */
  isBare: boolean;
}

export const useShell = create<Shell>()(() => ({
  panel: null,
  isMini: false,
  loudness: null,
  isDropping: false,
  isBare: false,
}));

export const togglePanel = (panel: Shell['panel']) =>
  useShell.setState((state) => ({ panel: state.panel === panel ? null : panel }));
