import { PictureView } from 'holy-player';
import { PixelRatio, processColor, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { type AnimatedStyle } from 'react-native-reanimated';

import { artworkAt } from '@/lib/artwork';

const DENSITY = Math.min(PixelRatio.get(), 2);
const Picture = Animated.createAnimatedComponent(PictureView);

interface Props {
  url: string | null | undefined;
  height: number;
  /** The colour the words lie on, taken from the picture. */
  surface: string;
  /** Moves the picture inside its card. */
  style?: StyleProp<AnimatedStyle<StyleProp<ViewStyle>>>;
}

/** The picture of a card. Towards the words it melts and becomes the glass they are written on. */
export function MeltedPicture({ url, height, surface, style }: Props) {
  return (
    <Picture
      source={artworkAt(url ?? undefined, height * DENSITY)}
      surface={processColor(surface)}
      style={[StyleSheet.absoluteFill, style]}
    />
  );
}
