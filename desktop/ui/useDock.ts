import { useWindowDimensions } from 'react-native';

import { useDock as usePhoneDock } from '@/hooks/useDock';
import { usePlayer } from '@/store/player';
import { size } from '@/theme';

export * from '@/hooks/useDock';

const WIDEST = 1240;
/** The buttons and the way through the song stand one above the other. */
const HIGH = 82;

/** A wide window has the tabs at its side, as a phone lying on its side has, and the song along its lower edge. */
export function useDock() {
  const { width, height } = useWindowDimensions();
  const hasPlayer = usePlayer((state) => state.queue.length > 0);
  const dock = usePhoneDock();
  if (!dock.isRail) return dock;
  const room = width - dock.beside - size.dockSide;
  const wide = Math.min(room, WIDEST);
  const shown = dock.bottom + (hasPlayer ? HIGH : 0);
  return {
    ...dock,
    mini: {
      left: dock.beside + (room - wide) / 2,
      top: height - dock.bottom - HIGH,
      width: wide,
      height: HIGH,
    },
    shown,
    contentPadding: shown + 26,
  };
}
