import { useEffect, useState } from 'react';

import { currentPosition, usePlayer } from '@/store/player';

/**
 * Playback position that updates itself, but only while the component is on screen
 * (`isActive`) and something is playing. Twice a second is enough for a progress bar;
 * sixty times a second would keep the processor busy for nothing.
 */
export function usePosition(isActive = true, intervalMs = 500): number {
  const isPlaying = usePlayer((state) => state.isPlaying);
  const timestamp = usePlayer((state) => state.timestamp);
  const [position, setPosition] = useState(currentPosition);

  useEffect(() => {
    if (!isActive) return;
    const update = () => setPosition(currentPosition());
    update();
    if (!isPlaying) return;
    const timer = setInterval(update, intervalMs);
    return () => clearInterval(timer);
  }, [isActive, isPlaying, timestamp, intervalMs]);

  return position;
}
