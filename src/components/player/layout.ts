import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDock, useIsLandscape } from '@/hooks/useDock';
import { device } from '@/lib/device';
import { GUTTER, size } from '@/theme';

export const HEADER = 56;
/** The glass with the line being sung, at the bottom of the main page. */
export const PANEL = size.mini;
/** Names, the progress line and the buttons. */
const CONTROLS = 236;
/** The progress line and the smaller buttons under the words. */
const COMPACT = 124;
/** The line being sung stands at this part of the height of the text. */
export const LINE_AT = 0.24;
/** Room above the first line, in the same parts. */
export const WORDS_FROM: number = 0;

export interface Rect {
  x: number;
  y: number;
  size: number;
}

/** The ring hangs over the cover; everything about it is measured in covers. */
const RING = 0.55;
const RISE = 0.085;
const ABOVE = 0.15;

export function ringOver(cover: Rect) {
  const width = cover.size * RING;
  const height = width * 0.23;
  return {
    width,
    height,
    left: cover.x + (cover.size - width) / 2,
    top: cover.y - cover.size * RISE - height / 2,
  };
}

/** In two columns the names go under the cover only if the screen is tall enough, as on a television. */
const TALL = 480;
/** And with so much of it left there is room for the volume. A remote has its own buttons for that. */
const HIGH = 640;
/** The volume with the air around it. */
const LOUD = 48;

/**
 * Places of the cover: in the dock, on the main page and in the corner of the lyrics. They are
 * computed, not measured, so that the cover can fly between them from the very first frame.
 */
export function usePlayerLayout() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isLandscape = useIsLandscape();
  const { mini: dock, bottom } = useDock();

  const mini: Rect = {
    x: dock.left + size.miniInset,
    y: dock.top + (size.mini - size.miniCover) / 2,
    size: size.miniCover,
  };
  const top = insets.top + HEADER;
  const common = { width, height, insets, isLandscape, dock, bottom, mini };

  if (isLandscape) {
    const isTall = height >= TALL;
    const hasVolume = height >= HIGH && !device.isTv;
    const paneWidth = Math.min(500, (width - insets.left - insets.right) * 0.43 - GUTTER);
    // On a tall screen the way back stands beside the light over the cover and takes no height.
    const start = isTall ? insets.top + 8 : top;
    const under = isTall ? CONTROLS + (hasVolume ? LOUD : 0) : 142;
    const room = height - start - bottom - under;
    const coverSize = Math.max(72, Math.min(paneWidth * (isTall ? 0.84 : 0.5), room / (1 + ABOVE)));
    const left = insets.left + GUTTER;
    const full: Rect = {
      x: isTall ? left + (paneWidth - coverSize) / 2 : left,
      y: start + coverSize * ABOVE,
      size: coverSize,
    };
    return { ...common, isTall, hasVolume, paneWidth, full, thumb: full, words: { top, bottom } };
  }

  const room = height - top - bottom - PANEL - CONTROLS - 6;
  const coverSize = Math.max(96, Math.min(width - 2 * 24, room / (1 + ABOVE), 460));
  const spare = Math.max(0, room - coverSize * (1 + ABOVE));
  const full: Rect = {
    x: (width - coverSize) / 2,
    y: top + coverSize * ABOVE + spare * 0.45,
    size: coverSize,
  };
  const thumb: Rect = { x: GUTTER, y: insets.top + 18, size: size.miniCover };
  /** Where the words or the queue are, from both edges of the screen. */
  const words = { top: thumb.y + thumb.size + 12, bottom: bottom + COMPACT };
  return { ...common, isTall: true, hasVolume: false, paneWidth: width - 2 * GUTTER, full, thumb, words };
}

export type PlayerLayout = ReturnType<typeof usePlayerLayout>;
