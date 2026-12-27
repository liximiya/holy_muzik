import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useChoice } from '@/store/choice';
import { usePlayer } from '@/store/player';
import { size } from '@/theme';

/** Wide enough for two columns, as on a tablet or a phone on its side. */
export function useIsLandscape(): boolean {
  const { width, height } = useWindowDimensions();
  return width > height * 1.15;
}

/** From this width the tabs and the song stand side by side. */
const WIDE = 600;
/** Tabs any wider than this would be too far apart. */
const TABS_WIDEST = 420;

/** Of the three tabs when they stand one above another. The longest of their names has to fit in. */
const UPRIGHT = 192;
const RAIL = 78;

/** What is done with several songs at once lies in one piece of glass, as large as the usual two. */
const CHOICE = { height: size.mini + size.dockGap + size.tabs, widest: 520, tallest: 452 };

/**
 * What is left for a page of the width of the screen: something may be cut out of one side, and the
 * glass may stand at the other.
 */
export function useRoom() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return { width: width - insets.left - insets.right, height };
}

/**
 * Places of the two pieces of glass: the song and the tabs. They come from the phone itself — its
 * width, its system buttons or gestures — so nothing is made for one model. They lie at the bottom
 * of the screen, but a screen on its side is low, and there they stand at the left edge. On a
 * television they can be reached from any row of a long list by pressing left.
 */
export function useDock() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const hasPlayer = usePlayer((state) => state.queue.length > 0);
  const isChoosing = useChoice((state) => state.list !== null);
  const isRail = useIsLandscape();
  const isWide = width >= WIDE;
  const left = insets.left + size.dockSide;
  const room = width - left - insets.right - size.dockSide;
  // Above the line of gestures, but not far from it; above the buttons with a little air.
  const bottom = Math.max(insets.bottom, 12) + (insets.bottom > 32 ? 4 : 0);

  if (isRail) {
    const free = height - insets.top - bottom;
    const top = insets.top + Math.max(4, (free - UPRIGHT - size.dockGap - size.mini) / 2);
    const tall = Math.min(free, CHOICE.tallest);
    const choice = { left, top: insets.top + (free - tall) / 2, width: RAIL, height: tall };
    return {
      isRail,
      isWide,
      bottom,
      choice,
      tabs: { left, top, width: RAIL, height: UPRIGHT },
      mini: {
        left: left + (RAIL - size.mini) / 2,
        top: top + UPRIGHT + size.dockGap,
        width: size.mini,
        height: size.mini,
      },
      beside: size.dockSide * 2 + RAIL,
      shown: bottom,
      contentPadding: bottom + 26,
    };
  }

  const tabsWidth = isWide ? Math.min(TABS_WIDEST, room * 0.46) : room;
  const tabs = {
    left: left + room - tabsWidth,
    top: height - bottom - size.tabs,
    width: tabsWidth,
    height: size.tabs,
  };
  const mini = {
    left,
    width: isWide ? room - tabsWidth - size.dockGap : room,
    height: size.mini,
    top: height - bottom - size.mini - (isWide ? 0 : size.tabs + size.dockGap),
  };
  const choiceWidth = Math.min(CHOICE.widest, room);
  const choice = {
    left: left + (room - choiceWidth) / 2,
    top: height - bottom - CHOICE.height,
    width: choiceWidth,
    height: CHOICE.height,
  };
  const shown =
    bottom + (isChoosing || (hasPlayer && !isWide) ? CHOICE.height : Math.max(size.tabs, size.mini));
  return {
    isRail,
    isWide,
    bottom,
    choice,
    tabs,
    mini,
    /** How much the glass takes from the side of a page. */
    beside: 0,
    /** How much of the screen the glass takes now. */
    shown,
    contentPadding: shown + 26,
  };
}
