import { device, isGlassTooHeavy, isStrongPhone } from '@/lib/device';
import { useSettings } from '@/store/settings';
import { useTired } from '@/store/tired';

/** True for real blur, false for the light glass: a colour that costs nothing. */
export function useRealBlur(): boolean {
  const isTired = useTired((state) => state.isTired);
  return useSettings((settings) => {
    if (settings.glass === 'light' || !device.allowsBlur) return false;
    return settings.glass === 'real' || (isStrongPhone && !isTired && !isGlassTooHeavy(settings));
  });
}
