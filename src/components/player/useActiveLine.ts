import { useEffect, useState } from 'react';

import { activeLineIndex, type LyricLine } from '@/services/lyrics/lrc';
import { currentPosition, usePlayer } from '@/store/player';

/** A line lights up slightly early: the eye needs time to reach it. */
const LEAD_MS = 180;

/**
 * Index of the line being sung. Instead of checking many times a second it sets one
 * timer for the moment when the next line begins.
 */
export function useActiveLine(lines: LyricLine[], isActive: boolean): number {
  const isPlaying = usePlayer((state) => state.isPlaying);
  const timestamp = usePlayer((state) => state.timestamp);
  const [index, setIndex] = useState(-1);

  useEffect(() => {
    if (!isActive || lines.length === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const position = currentPosition() + LEAD_MS;
      const active = activeLineIndex(lines, position);
      setIndex(active);
      const next = lines[active + 1];
      if (isPlaying && next) timer = setTimeout(update, Math.max(30, next.timeMs - position + 10));
    };
    update();
    return () => clearTimeout(timer);
  }, [lines, isActive, isPlaying, timestamp]);

  return index;
}
