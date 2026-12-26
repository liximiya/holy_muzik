import HolyPlayer from 'holy-player';
import { AppState } from 'react-native';

import { device, isEmulator, isGlassTooHeavy, isStrongPhone, VERSION } from '@/lib/device';
import { changeSettings, useSettings } from '@/store/settings';
import { useTired } from '@/store/tired';

/** Just after the app has opened it is busy with other things, and late pictures say nothing about glass. */
const WARM_UP_MS = 10_000;
/** So long without trouble means that the phone copes. */
const CALM_MS = 120_000;

/**
 * A phone with much memory may still have a weak graphics chip. While the choice of glass is left
 * to the app, it watches whether pictures come in time. If they do not, the glass becomes light until
 * the app is opened again: the phone may only have been busy. After a few times in a row it stays so.
 */
export function watchSmoothness(): () => void {
  if (!isStrongPhone || !device.allowsBlur || isEmulator) return () => undefined;
  let timers: ReturnType<typeof setTimeout>[] = [];

  const rest = () => {
    timers.forEach(clearTimeout);
    timers = [];
    HolyPlayer.watchSmoothness(false);
  };
  const begin = () => {
    rest();
    useTired.setState({ isTired: false });
    const settings = useSettings.getState();
    if (settings.glass !== 'auto' || isGlassTooHeavy(settings) || AppState.currentState !== 'active') return;
    timers = [
      setTimeout(() => HolyPlayer.watchSmoothness(true), WARM_UP_MS),
      setTimeout(() => {
        if (useSettings.getState().heavy.times > 0) changeSettings({ heavy: { version: VERSION, times: 0 } });
      }, CALM_MS),
    ];
  };

  const heavy = HolyPlayer.addListener('onHeavy', () => {
    rest();
    useTired.setState({ isTired: true });
    const { version, times } = useSettings.getState().heavy;
    changeSettings({ heavy: { version: VERSION, times: version === VERSION ? times + 1 : 1 } });
  });
  const visits = AppState.addEventListener('change', (state) => (state === 'active' ? begin() : rest()));
  const choice = useSettings.subscribe((now, before) => {
    if (now.glass !== before.glass) begin();
  });
  begin();
  return () => {
    heavy.remove();
    visits.remove();
    choice();
    rest();
  };
}
