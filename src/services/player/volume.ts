import HolyPlayer from 'holy-player';
import { useCallback, useEffect, useState } from 'react';

/** The phone's media volume, 0…1. Follows the hardware buttons too. */
export function useVolume(isActive: boolean): [number, (value: number | null) => void] {
  const [volume, setVolume] = useState(0.5);

  useEffect(() => {
    if (!isActive) return;
    HolyPlayer.getVolume()
      .then(setVolume)
      .catch(() => undefined);
    const subscription = HolyPlayer.addListener('onVolume', (event) => setVolume(event.volume));
    return () => subscription.remove();
  }, [isActive]);

  const change = useCallback((value: number | null) => {
    if (value === null) return;
    setVolume(value);
    void HolyPlayer.setVolume(value);
  }, []);

  return [volume, change];
}
