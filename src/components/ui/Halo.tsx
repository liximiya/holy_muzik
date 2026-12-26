import { HaloView, OrbitView } from 'holy-player';
import { processColor, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { isStrongPhone } from '@/lib/device';
import { color } from '@/theme';

interface Props {
  /** The ring itself; its light goes beyond these bounds. */
  width: number;
  height?: number;
  thickness?: number;
  reach?: number;
  /** How far down the light falls on what stands under the ring. */
  fall?: number;
  tint?: string;
  isLit?: boolean;
  /** False while something covers it. */
  isActive?: boolean;
  /** Burns to the beat of the music. */
  listens?: boolean;
  /** One picture: for rings too small to be worth animating. */
  isStill?: boolean;
  /** Covers that circle along the ring. */
  covers?: string[];
  /** Radius of the nearest of them. */
  discRadius?: number;
  style?: StyleProp<ViewStyle>;
}

/** The sign of the app: a ring of light above whatever is playing. */
export function Halo({
  width,
  height = width * 0.23,
  thickness = Math.max(1.5, width * 0.024),
  reach = width * 0.27,
  fall = 0,
  tint = color.light,
  isLit = true,
  isActive = true,
  listens = false,
  isStill = false,
  covers,
  discRadius = 0,
  style,
}: Props) {
  const spread = Math.max(reach * 1.25, discRadius * 1.8);
  const below = Math.max(spread, fall);
  const light = {
    ringWidth: width,
    ringHeight: height,
    ringTop: spread + height / 2,
    thickness,
    reach,
    fall,
    tint: processColor(tint),
    isLit,
    isActive,
    listens,
    isStill,
    isSimple: !isStrongPhone,
    style: [styles.light, { left: -spread, right: -spread, top: -spread, bottom: -below }],
  };
  return (
    <View pointerEvents="none" accessible={false} style={[{ width, height }, style]}>
      {covers ? <OrbitView {...light} covers={covers} discRadius={discRadius} /> : <HaloView {...light} />}
    </View>
  );
}

const styles = StyleSheet.create({ light: { position: 'absolute' } });
