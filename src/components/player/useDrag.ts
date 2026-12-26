import { usePanGesture } from 'react-native-gesture-handler';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

/** Seconds of flight added to the finger's movement to guess where it was heading. */
const MOMENTUM = 0.18;

interface Options {
  /** Goes from 0 (below) to 1 (above) along with the finger. */
  value: SharedValue<number>;
  /** The way from 0 to 1, in points. */
  travel: number;
  direction: 'up' | 'down';
  isEnabled?: boolean;
  onStart?: () => void;
  /** A worklet: throws the value to its end with the speed of the finger. */
  release: (isUp: boolean, velocity: number) => void;
  onEnd: (isUp: boolean) => void;
}

/** Pulls a sheet up or down. Runs on the UI thread; React hears only of the beginning and the end. */
export function useDrag({ value, travel, direction, isEnabled = true, onStart, release, onEnd }: Options) {
  const start = useSharedValue(0);
  return usePanGesture({
    enabled: isEnabled,
    activeOffsetY: direction === 'up' ? [-8, 1000] : [-1000, 12],
    failOffsetX: [-24, 24],
    onActivate: () => {
      'worklet';
      // The value may still be flying: the finger catches it where it is.
      start.set(value.get());
      value.set(value.get());
      if (onStart) scheduleOnRN(onStart);
    },
    onUpdate: (event) => {
      'worklet';
      value.set(Math.min(1, Math.max(0, start.get() - event.translationY / travel)));
    },
    onDeactivate: (event) => {
      'worklet';
      const speed = -event.velocityY / travel;
      const isUp = value.get() + speed * MOMENTUM > 0.5;
      release(isUp, speed);
      scheduleOnRN(onEnd, isUp);
    },
  });
}
