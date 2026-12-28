import { useState } from 'react';

import { HEADER, usePlayerLayout as usePhoneLayout, type Rect } from '@/components/player/layout';
import { useLyrics } from '@/services/lyrics';
import { useCurrentTrack } from '@/store/player';
import { usePlayerView } from '@/store/playerView';

import { useShell } from './shell/state';

export * from '@/components/player/layout';

/** The line being sung stands a little above the middle, and the first one begins there too. */
export const LINE_AT = 0.4;
export const WORDS_FROM = 0.36;

/** The progress line and the buttons along the lower edge. */
export const FOOTER = 128;
const ABOVE = 0.15;
const WIDEST = 1400;

const between = (least: number, value: number, most: number) => Math.min(most, Math.max(least, value));

/** What stands beside the cover. A song without words is alone in the middle. */
function useSide() {
  const page = usePlayerView((state) => state.page);
  const isBare = useShell((state) => state.isBare);
  const { lyrics, isLoading } = useLyrics(useCurrentTrack());
  const [hasWords, setHasWords] = useState(true);
  // While the words of the next song are looked for, everything stays in its place.
  const found = isLoading ? hasWords : !!lyrics && (lyrics.lines.length > 0 || !!lyrics.plain);
  if (found !== hasWords) setHasWords(found);
  const side = page === 'queue' ? 'queue' : found && !isBare ? 'words' : null;
  return { side, hasWords: found } as const;
}

/** In a wide window: the cover and the words as one group in the middle, and all the buttons under both. */
export function usePlayerLayout() {
  const phone = usePhoneLayout();
  const { side, hasWords } = useSide();
  const { width, height, insets, isLandscape, dock, bottom, mini } = phone;
  const start = insets.top + HEADER;
  const air = between(24, width * 0.045, 96);
  const whole = Math.min(WIDEST, width - 2 * air);
  const left = (width - whole) / 2;
  const tall = height - start - FOOTER - bottom - 10;
  const wide = { left, width: whole, side, hasWords, words: { left: 0, width: 0, top: start, height: tall } };
  if (!isLandscape) return { ...phone, wide };

  const cover = Math.max(
    96,
    Math.min(tall / (1 + ABOVE), side ? whole * 0.4 : whole * 0.6, side ? 600 : 680),
  );
  const gap = between(32, whole * 0.055, 88);
  const full: Rect = {
    x: side ? left : (width - cover) / 2,
    y: start + (tall - cover * (1 + ABOVE)) / 2 + cover * ABOVE,
    size: cover,
  };
  const words = { ...wide.words, left: left + cover + gap, width: whole - cover - gap };
  return {
    ...phone,
    mini: { ...mini, x: dock.left + 16, y: dock.top + (dock.height - mini.size) / 2 },
    full,
    thumb: full,
    wide: { ...wide, words },
  };
}

export type PlayerLayout = ReturnType<typeof usePlayerLayout>;
