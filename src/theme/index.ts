import { Platform } from 'react-native';
import { Easing } from 'react-native-reanimated';

/** Glass over living colour. All the colour in the app comes from the covers. */
export const color = {
  /** Seen only for a moment, before the colour of a page has been painted. */
  background: '#0B090C',
  /** A tile without a picture. */
  raised: 'rgba(255,255,255,0.09)',
  sheet: '#17141A',
  pressed: 'rgba(255,255,255,0.12)',
  control: 'rgba(255,255,255,0.15)',
  hairline: 'rgba(255,255,255,0.13)',
  text: '#FFFFFF',
  secondary: 'rgba(255,255,255,0.77)',
  tertiary: 'rgba(255,255,255,0.60)',
  faint: 'rgba(255,255,255,0.24)',
  /** Words on something white. */
  ink: '#0B090C',
  /** The light when nothing is playing. */
  light: '#FFC58C',
} as const;

/** The colours of a page while there is no song to take them from: the sky before sunrise. */
// prettier-ignore
export const DAWN =
  'E8843F' + 'DE6248' + 'B8406A' + '5B3BA8' +
  'D0583C' + 'C43A5C' + '7C2F86' + '3A3FA6' +
  '8E2F4C' + '6A2468' + '34308A' + '1F4A8E' +
  '4A1D4A' + '2E1C5C' + '1B2C6A' + '16405F';

export const radius = {
  small: 9,
  cover: 12,
  tile: 18,
  control: 18,
  card: 28,
  dock: 32,
  sheet: 34,
  pill: 999,
} as const;

/** Distance from the screen edge to the content. */
export const GUTTER = 20;

const FONT = 'Onest';

/** Before Android 9 there are two weights only, and everything between them would look like the lighter one. */
export const semibold = Number(Platform.Version) < 28 ? '700' : '600';

/** Large text is set tighter, small text looser: otherwise both read unevenly. */
export const typography = {
  display: { fontFamily: FONT, fontWeight: '700', fontSize: 32, lineHeight: 38, letterSpacing: -0.9 },
  title: { fontFamily: FONT, fontWeight: '700', fontSize: 23, lineHeight: 29, letterSpacing: -0.5 },
  heading: { fontFamily: FONT, fontWeight: semibold, fontSize: 19, lineHeight: 25, letterSpacing: -0.3 },
  body: { fontFamily: FONT, fontWeight: '500', fontSize: 16, lineHeight: 22, letterSpacing: -0.1 },
  label: { fontFamily: FONT, fontWeight: semibold, fontSize: 15, lineHeight: 20, letterSpacing: -0.1 },
  caption: { fontFamily: FONT, fontWeight: '500', fontSize: 13, lineHeight: 18, letterSpacing: 0 },
  micro: { fontFamily: FONT, fontWeight: semibold, fontSize: 11, lineHeight: 14, letterSpacing: 0.1 },
} as const;

export const motion = {
  easeOut: Easing.bezier(0.23, 1, 0.32, 1),
  easeInOut: Easing.bezier(0.77, 0, 0.175, 1),
  press: 120,
  quick: 180,
  /** For anything released by a finger. */
  settle: { duration: 400, dampingRatio: 1 },
  sheet: { duration: 360, dampingRatio: 0.88 },
  /** For the player growing out of the dock: long enough to be seen, and alive at the end. */
  open: { duration: 520, dampingRatio: 0.82 },
  /** For the line that flies out of its glass and becomes the whole text. */
  words: { duration: 460, dampingRatio: 0.95 },
  /** For small things that may show off a little: a heart, the drop under a tab. */
  lively: { duration: 420, dampingRatio: 0.62 },
} as const;

export const size = {
  /** The two pieces of glass at the bottom of the screen, and the air around them. */
  tabs: 62,
  mini: 64,
  dockSide: 12,
  dockGap: 8,
  miniCover: 46,
  miniInset: 9,
  row: 68,
  cover: 52,
  touch: 48,
} as const;
