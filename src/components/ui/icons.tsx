import { SignView } from 'holy-player';
import type { ComponentType } from 'react';
import { processColor } from 'react-native';

/**
 * The icons of the app, drawn for it as one family: a grid of 24 points, a round line, plain
 * and familiar shapes. `shape` can be filled (a liked song, the open tab), `solid` always is,
 * `soft` is a quieter second line, `hole` is cut out of a filled shape.
 */
export interface IconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
  isFilled?: boolean;
}

/** `parts` is the icon as Android draws it. */
export type Icon = ComponentType<IconProps> & { parts: string };

type Part = readonly [path: string, kind?: 'shape' | 'solid' | 'soft' | 'hole'];

function icon(...drawn: readonly Part[]): Icon {
  const parts = drawn.map(([path, kind = 'line']) => `${kind} ${path}`).join('\n');
  function DrawnIcon({ size = 24, color = '#FFFFFF', strokeWidth = 1.8, isFilled = false }: IconProps) {
    return (
      <SignView
        parts={parts}
        tint={processColor(color)}
        thickness={strokeWidth}
        isFilled={isFilled}
        style={{ width: size, height: size }}
      />
    );
  }
  return Object.assign(DrawnIcon, { parts });
}

export const Home = icon(
  [
    'M3.9 10.95c0-.66.3-1.29.82-1.7l5.9-4.66a2.23 2.23 0 0 1 2.76 0l5.9 4.66c.52.41.82 1.04.82 1.7v7.1a2.2 2.2 0 0 1-2.2 2.2H6.1a2.2 2.2 0 0 1-2.2-2.2Z',
    'shape',
  ],
  ['M9.7 20.2v-4.6a1.3 1.3 0 0 1 1.3-1.3h2a1.3 1.3 0 0 1 1.3 1.3v4.6', 'hole'],
);

export const Search = icon(['M3.9 10.8a6.9 6.9 0 1 0 13.8 0a6.9 6.9 0 1 0 -13.8 0Z'], ['M15.9 15.9l4.6 4.6']);

export const Library = icon(['M4.6 4.3v15.4M9.5 4.3v15.4'], ['M14.1 5l5.3 14.4']);

export const Gear = icon(
  [
    'M10.38 5.24L10.58 3.01A9.1 9.1 0 0 1 13.42 3.01L13.62 5.24A6.95 6.95 0 0 1 15.63 6.07L17.35 4.64A9.1 9.1 0 0 1 19.36 6.65L17.93 8.37A6.95 6.95 0 0 1 18.76 10.38L20.99 10.58A9.1 9.1 0 0 1 20.99 13.42L18.76 13.62A6.95 6.95 0 0 1 17.93 15.63L19.36 17.35A9.1 9.1 0 0 1 17.35 19.36L15.63 17.93A6.95 6.95 0 0 1 13.62 18.76L13.42 20.99A9.1 9.1 0 0 1 10.58 20.99L10.38 18.76A6.95 6.95 0 0 1 8.37 17.93L6.65 19.36A9.1 9.1 0 0 1 4.64 17.35L6.07 15.63A6.95 6.95 0 0 1 5.24 13.62L3.01 13.42A9.1 9.1 0 0 1 3.01 10.58L5.24 10.38A6.95 6.95 0 0 1 6.07 8.37L4.64 6.65A9.1 9.1 0 0 1 6.65 4.64L8.37 6.07A6.95 6.95 0 0 1 10.38 5.24Z',
  ],
  ['M9.3 12a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0 -5.4 0Z'],
);

export const Heart = icon([
  'M12 20.3C6.3 16.7 3.1 13.3 3.1 9.2a4.95 4.95 0 0 1 8.9-3 4.95 4.95 0 0 1 8.9 3c0 4.1-3.2 7.5-8.9 11.1Z',
  'shape',
]);

export const Download = icon(
  ['M12 3.8v11'],
  ['M7.6 10.7l4.4 4.4 4.4-4.4'],
  ['M4.2 16.4v1.7a2.2 2.2 0 0 0 2.2 2.2h11.2a2.2 2.2 0 0 0 2.2-2.2v-1.7', 'soft'],
);

export const Downloaded = icon(
  ['M3.3 12a8.7 8.7 0 1 0 17.4 0a8.7 8.7 0 1 0 -17.4 0Z'],
  ['M8 12.3l2.8 2.8 5.3-5.6'],
);

export const Repeat = icon(
  ['M3.7 11.6c0-3 2.4-5.3 5.5-5.3h9'],
  ['M15.4 3.2l3.1 3.1-3.1 3.1'],
  ['M20.3 12.4c0 3-2.4 5.3-5.5 5.3h-9'],
  ['M8.6 20.8l-3.1-3.1 3.1-3.1'],
);

export const Shuffle = icon(
  ['M3.5 17.2h2.3c2 0 3.3-.9 4.5-2.7l3.4-5C14.9 7.7 16.2 6.8 18.2 6.8h2.2'],
  ['M17.7 3.9l2.9 2.9-2.9 2.9'],
  ['M3.5 6.8h2.3c1.7 0 2.9.7 3.9 2M14.3 15.2c1 1.3 2.2 2 3.9 2h2.2M17.7 14.3l2.9 2.9-2.9 2.9'],
);

export const Play = icon([
  'M7 5c0-1.56 1.72-2.5 3.03-1.65l10.57 6.92a2.08 2.08 0 0 1 0 3.46L10.03 20.65C8.72 21.5 7 20.56 7 19Z',
  'solid',
]);

export const Pause = icon([
  'M7.9 3.5h1.2a1.9 1.9 0 0 1 1.9 1.9v13.2a1.9 1.9 0 0 1-1.9 1.9H7.9A1.9 1.9 0 0 1 6 18.6V5.4a1.9 1.9 0 0 1 1.9-1.9ZM14.9 3.5h1.2A1.9 1.9 0 0 1 18 5.4v13.2a1.9 1.9 0 0 1-1.9 1.9h-1.2a1.9 1.9 0 0 1-1.9-1.9V5.4a1.9 1.9 0 0 1 1.9-1.9Z',
  'solid',
]);

export const Next = icon(
  [
    'M4.3 6.1c0-1.3 1.43-2.08 2.52-1.37l9.03 5.9a1.64 1.64 0 0 1 0 2.74l-9.03 5.9c-1.09.71-2.52-.07-2.52-1.37Z',
    'solid',
  ],
  ['M18.7 4.7a1.15 1.15 0 0 1 1.15 1.15v12.3a1.15 1.15 0 0 1-2.3 0V5.85A1.15 1.15 0 0 1 18.7 4.7Z', 'solid'],
);

export const Previous = icon(
  [
    'M19.7 6.1c0-1.3-1.43-2.08-2.52-1.37l-9.03 5.9a1.64 1.64 0 0 0 0 2.74l9.03 5.9c1.09.71 2.52-.07 2.52-1.37Z',
    'solid',
  ],
  ['M5.3 4.7a1.15 1.15 0 0 0-1.15 1.15v12.3a1.15 1.15 0 0 0 2.3 0V5.85A1.15 1.15 0 0 0 5.3 4.7Z', 'solid'],
);

export const Lyrics = icon(['M4 6.5h16M4 17.5h9', 'soft'], ['M4 12h13']);

export const Queue = icon(
  ['M4 6.5h16M4 12h8.5M4 17.5h6.5'],
  [
    'M15.2 12.9c0-.7.76-1.13 1.35-.76l4.7 2.95a.9.9 0 0 1 0 1.52l-4.7 2.95c-.59.37-1.35-.06-1.35-.76Z',
    'solid',
  ],
);

export const Moon = icon(['M20.2 14.7A8.7 8.7 0 1 1 9.3 3.8a7.1 7.1 0 0 0 10.9 10.9Z', 'shape']);

export const Share = icon(
  ['M15 5.4a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0Z'],
  ['M4.2 12a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0Z'],
  ['M15 18.6a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0Z'],
  ['M8.8 10.8l6.4-4M8.8 13.2l6.4 4'],
);

export const More = icon(
  ['M3.4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0Z', 'solid'],
  ['M10.4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0Z', 'solid'],
  ['M17.4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0Z', 'solid'],
);

export const Close = icon(['M6 6l12 12M18 6L6 18']);

export const Check = icon(['M4.8 12.7l4.7 4.6L19.3 7']);

export const CheckAll = icon(
  ['M3.6 7.4l1.9 1.9L9 5.6M3.6 16.2l1.9 1.9L9 14.4'],
  ['M12.8 7.6h7.6M12.8 16.4h7.6'],
);

export const ChevronDown = icon(['M5 9l7 6.3L19 9']);

export const ChevronRight = icon(['M9.3 5l6 7-6 7']);

export const ChevronLeft = icon(['M14.7 5l-6 7 6 7']);

export const Plus = icon(['M12 4.5v15M4.5 12h15']);

export const AddToList = icon(['M4 6.5h16M4 12h8.5M4 17.5h6.5'], ['M17.3 13.4v7M13.8 16.9h7']);

export const RemoveFromList = icon(['M4 6.5h16M4 12h8.5M4 17.5h6.5'], ['M13.8 16.9h7']);

export const PlayNext = icon(
  ['M4.3 3.9c0-.55.6-.9 1.08-.6l4 2.5a.7.7 0 0 1 0 1.2l-4 2.5c-.48.3-1.08-.05-1.08-.6Z', 'solid'],
  ['M13.5 6.4H20M4 13h16M4 18.5h11'],
);

export const AddToEnd = icon(['M4 5.8h16M4 11.3h16M4 16.8h6'], ['M17 14.5v6M14.3 18l2.7 2.6L19.7 18']);

export const Radio = icon(
  ['M10.1 12a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0Z', 'solid'],
  ['M8.3 8.3a5.2 5.2 0 0 0 0 7.4M15.7 8.3a5.2 5.2 0 0 1 0 7.4'],
  ['M5.5 5.5a9.2 9.2 0 0 0 0 13M18.5 5.5a9.2 9.2 0 0 1 0 13', 'soft'],
);

export const Person = icon(
  ['M8.1 8a3.9 3.9 0 1 0 7.8 0a3.9 3.9 0 1 0 -7.8 0Z'],
  ['M4.7 20.2c.7-3.5 3.5-5.5 7.3-5.5s6.6 2 7.3 5.5'],
);

export const Disc = icon(
  ['M3.3 12a8.7 8.7 0 1 0 17.4 0a8.7 8.7 0 1 0 -17.4 0Z'],
  ['M9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0Z'],
);

export const Import = icon(
  ['M3.5 12h10.5M10.5 8.3l3.7 3.7-3.7 3.7'],
  ['M9.5 4.3h7.8a2.7 2.7 0 0 1 2.7 2.7v10a2.7 2.7 0 0 1-2.7 2.7H9.5', 'soft'],
);

export const Link = icon(
  ['M10.1 13.9a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1'],
  ['M13.9 10.1a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'],
);

export const Trash = icon(
  ['M4.3 6.8h15.4M9.1 6.6V5.2a1.7 1.7 0 0 1 1.7-1.7h2.4a1.7 1.7 0 0 1 1.7 1.7v1.4'],
  ['M6.2 6.8l.8 11.5a2.3 2.3 0 0 0 2.3 2.1h5.4a2.3 2.3 0 0 0 2.3-2.1l.8-11.5'],
  ['M10.2 11v5.2M13.8 11v5.2', 'soft'],
);

export const Hide = icon(
  ['M3.4 12s3.2-5.9 8.6-5.9s8.6 5.9 8.6 5.9s-3.2 5.9-8.6 5.9S3.4 12 3.4 12Z'],
  ['M9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0Z', 'soft'],
  ['M5.4 4.6l13.2 14.8'],
);

export const Pencil = icon(
  ['M4.3 19.7l1-4.5L15.7 4.8a2.47 2.47 0 0 1 3.5 3.5L8.8 18.7Z'],
  ['M13.5 7l3.5 3.5', 'soft'],
);

export const Picture = icon(
  ['M3.9 7.4a3 3 0 0 1 3-3h10.2a3 3 0 0 1 3 3v9.2a3 3 0 0 1-3 3H6.9a3 3 0 0 1-3-3Z'],
  ['M4.2 16.4l3.9-3.9a1.9 1.9 0 0 1 2.7 0l5.9 6M14.2 16l1.3-1.3a1.9 1.9 0 0 1 2.7 0l1.6 1.6'],
  ['M14.2 8.9a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0Z', 'soft'],
);

export const Merge = icon(
  ['M4.2 5.6h2.9c1.4 0 2.7.7 3.4 1.9l3 5a4 4 0 0 0 3.4 1.9h3'],
  ['M4.2 18.4h2.9c1.4 0 2.7-.7 3.4-1.9l.5-.9', 'soft'],
  ['M17.1 11.4l3 3-3 3'],
);

export const Grip = icon(['M6 9.5h12M6 14.5h12']);

export const Clock = icon(['M3.3 12a8.7 8.7 0 1 0 17.4 0a8.7 8.7 0 1 0 -17.4 0Z'], ['M12 7.2V12l3.2 2.2']);

export const Volume = icon(
  ['M3.8 9.7v4.6h3.4l4.9 4.1V5.6L7.2 9.7Z', 'shape'],
  ['M15.6 9.2a4 4 0 0 1 0 5.6'],
  ['M18.1 6.6a7.6 7.6 0 0 1 0 10.8', 'soft'],
);

export const Phone = icon(
  [
    'M8.2 2.8h7.6a2.4 2.4 0 0 1 2.4 2.4v13.6a2.4 2.4 0 0 1-2.4 2.4H8.2a2.4 2.4 0 0 1-2.4-2.4V5.2a2.4 2.4 0 0 1 2.4-2.4Z',
  ],
  ['M10.3 18.4h3.4', 'soft'],
);

/** What the others look like from a phone, and the phone from them. */
export const Handset = icon(
  [
    'M8.2 2.8h7.6a2.4 2.4 0 0 1 2.4 2.4v13.6a2.4 2.4 0 0 1-2.4 2.4H8.2a2.4 2.4 0 0 1-2.4-2.4V5.2a2.4 2.4 0 0 1 2.4-2.4Z',
  ],
  ['M10.3 18.4h3.4', 'soft'],
);

export const Television = icon(
  [
    'M5 4.8h14a2.2 2.2 0 0 1 2.2 2.2v8.2a2.2 2.2 0 0 1-2.2 2.2H5a2.2 2.2 0 0 1-2.2-2.2V7A2.2 2.2 0 0 1 5 4.8Z',
  ],
  ['M8 20.2h8', 'soft'],
);

export const Computer = icon(
  ['M6.4 4.6h11.2a1.9 1.9 0 0 1 1.9 1.9v8.7h-15V6.5a1.9 1.9 0 0 1 1.9-1.9Z'],
  ['M2.8 18.6h18.4'],
);

export const Sync = icon(
  ['M19.6 10.2A8 8 0 0 0 5.3 7.6L3.9 9.5'],
  ['M3.7 5.3v4.3H8'],
  ['M4.4 13.8a8 8 0 0 0 14.3 2.6l1.4-1.9'],
  ['M20.3 18.7v-4.3H16'],
);

export const Note = icon(
  ['M9 17.9V6.5l10.5-2.3v11.4'],
  ['M3.8 17.9a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0Z'],
  ['M14.3 15.6a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0Z'],
);

export const NoWifi = icon(
  [
    'M2.8 9.3A13.5 13.5 0 0 1 12 5.7c1 0 2 .1 2.9.3M21.2 9.3c-.7-.6-1.4-1.2-2.2-1.7M6.3 13a8.6 8.6 0 0 1 4.3-2.2M12 18.3h.01',
  ],
  ['M4 3.5l16.5 16.5'],
);

export const Alert = icon(
  ['M3.3 12a8.7 8.7 0 1 0 17.4 0a8.7 8.7 0 1 0 -17.4 0Z'],
  ['M12 7.5v5.2M12 16.2h.01'],
);

/** Two stars with four rays: something has been made with care. */
export const Sparkles = icon(
  [
    'M10.2 5.2c.7 4.2 2 5.6 6.2 6.3c-4.2.7-5.5 2.1-6.2 6.3c-.7-4.2-2-5.6-6.2-6.3c4.2-.7 5.5-2.1 6.2-6.3Z',
    'shape',
  ],
  [
    'M18.2 3.6c.3 1.9.9 2.5 2.6 2.8c-1.7.3-2.3.9-2.6 2.8c-.3-1.9-.9-2.5-2.6-2.8c1.7-.3 2.3-.9 2.6-2.8Z',
    'solid',
  ],
  ['M17.6 16.4c.2 1.4.7 1.9 2 2.1c-1.3.2-1.8.7-2 2.1c-.2-1.4-.7-1.9-2-2.1c1.3-.2 1.8-.7 2-2.1Z', 'solid'],
);

export const Refresh = icon(['M19.2 14.6a7.65 7.65 0 1 1-1.8-8L20.4 9.4'], ['M20.4 4.6v4.8h-4.8']);

export const Ban = icon(['M3.3 12a8.7 8.7 0 1 0 17.4 0a8.7 8.7 0 1 0 -17.4 0Z'], ['M5.9 5.9l12.2 12.2']);

/** A sheet of paper with a list on it. */
export const Paper = icon(
  ['M13.4 3.4H7.6a2.2 2.2 0 0 0-2.2 2.2v12.8a2.2 2.2 0 0 0 2.2 2.2h8.8a2.2 2.2 0 0 0 2.2-2.2V8.6z'],
  ['M13.4 3.4v5.2h5.2'],
  ['M9 13h6M9 16.6h3.8', 'soft'],
);

export const Paste = icon(
  [
    'M8.6 5H7a2.2 2.2 0 0 0-2.2 2.2v11.1A2.2 2.2 0 0 0 7 20.5h10a2.2 2.2 0 0 0 2.2-2.2V7.2A2.2 2.2 0 0 0 17 5h-1.6',
  ],
  [
    'M10 3.4h4a1.4 1.4 0 0 1 1.4 1.4v.6A1.4 1.4 0 0 1 14 6.8h-4a1.4 1.4 0 0 1-1.4-1.4v-.6A1.4 1.4 0 0 1 10 3.4Z',
  ],
);

export const Widget = icon(
  [
    'M5.9 4h3.7a1.9 1.9 0 0 1 1.9 1.9v3.7a1.9 1.9 0 0 1-1.9 1.9H5.9A1.9 1.9 0 0 1 4 9.6V5.9A1.9 1.9 0 0 1 5.9 4Z',
  ],
  ['M13 7.7a3.7 3.7 0 1 0 7.4 0a3.7 3.7 0 1 0 -7.4 0Z'],
  [
    'M5.9 14.5h12.2a1.9 1.9 0 0 1 1.9 1.9v1.7a1.9 1.9 0 0 1-1.9 1.9H5.9A1.9 1.9 0 0 1 4 18.1v-1.7a1.9 1.9 0 0 1 1.9-1.9Z',
  ],
);

export const RepeatOne = icon(
  ['M3.7 11.6c0-3 2.4-5.3 5.5-5.3h9'],
  ['M15.4 3.2l3.1 3.1-3.1 3.1'],
  ['M20.3 12.4c0 3-2.4 5.3-5.5 5.3h-9'],
  ['M8.6 20.8l-3.1-3.1 3.1-3.1'],
  ['M10.9 10.7l1.6-1.1v4.9'],
);
