import { CoverView } from 'holy-player';
import { PixelRatio } from 'react-native';

import { artworkAt } from '@/lib/artwork';
import { radius as radii } from '@/theme';

import { Note, Person } from './icons';

interface Props {
  /** Null if there is none, undefined as long as that is not known. */
  url: string | null | undefined;
  size: number;
  radius?: number;
  /** A photo of an artist, always round. */
  isFace?: boolean;
  /** Shows the copy of this size, most likely already loaded, while the sharp one is on its way. */
  previewSize?: number;
  /** Used when the first address does not open. */
  spareUrl?: string | null;
}

// 2× is already sharp for photographs; 3× only costs memory.
const DENSITY = Math.min(PixelRatio.get(), 2);

/** A cover downloaded and decoded at the size it is shown, never larger. What has none is marked with a note. */
export function Cover({ url, size, radius = radii.cover, isFace = false, previewSize, spareUrl }: Props) {
  const mark = isFace ? Person : Note;
  return (
    <CoverView
      source={artworkAt(url ?? undefined, size * DENSITY)}
      spare={spareUrl}
      preview={previewSize ? artworkAt(url ?? undefined, previewSize * DENSITY) : undefined}
      sign={url === undefined ? undefined : mark.parts}
      corner={isFace ? size / 2 : radius}
      style={{ width: size, height: size }}
    />
  );
}
