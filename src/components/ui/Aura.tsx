import { AuraView } from 'holy-player';
import { StyleSheet } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { isStrongPhone } from '@/lib/device';
import { usePlayer } from '@/store/player';
import { DAWN } from '@/theme';

interface Props {
  /** `ArtworkLook.mesh` of some cover. */
  mesh?: string;
  /** How much darker the lower part is. */
  veil?: number;
  light?: number;
  /** False while something covers it. */
  isActive?: boolean;
  /** Breathes with the music. */
  listens?: boolean;
  /** Where new colours come from, in parts of the view. */
  originX?: number;
  originY?: number;
}

/** Living colour: a cover melted and slowly flowing. This is what all the glass lies on. */
export function Aura({
  mesh = DAWN,
  veil = 0.62,
  light = 1,
  isActive = true,
  listens = false,
  originX = 0.5,
  originY = 0.92,
}: Props) {
  const isReduced = useReducedMotion();
  const isAwake = usePlayer((state) => state.wantsToPlay);
  return (
    <AuraView
      pointerEvents="none"
      mesh={mesh}
      veil={veil}
      light={light}
      isActive={isActive}
      listens={listens}
      isAwake={isAwake}
      // To flow, the whole screen is drawn again and again: too much for a weak phone.
      isStill={!isStrongPhone || isReduced}
      originX={originX}
      originY={originY}
      style={StyleSheet.absoluteFill}
    />
  );
}
