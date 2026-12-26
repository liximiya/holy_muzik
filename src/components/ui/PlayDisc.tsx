import { FIRST } from 'holy-player';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { PlaySign } from '@/components/player/Transport';
import { color } from '@/theme';

import { Spinner } from './Spinner';
import { Touchable } from './Touchable';

interface Props {
  size?: number;
  label: string;
  isPlaying: boolean;
  isBusy?: boolean;
  /** A bright colour, like `ArtworkLook.halo`. */
  tint?: string;
  /** The arrows of a remote stand on it when the page opens. */
  isFirst?: boolean;
  /** How far around it a finger still means it. */
  hitSlop?: number;
  /** Whether the arrows of a remote stop at it. */
  focusable?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}

/** The button that starts music, in the bright colour of its cover, like a lens with light inside. */
export function PlayDisc({
  size = 58,
  label,
  isPlaying,
  isBusy = false,
  tint = color.text,
  isFirst = false,
  hitSlop,
  focusable,
  onPress,
  style,
}: Props) {
  return (
    <Touchable
      nativeID={isFirst ? FIRST : undefined}
      accessibilityLabel={label}
      pressedScale={0.9}
      hitSlop={hitSlop}
      focusable={focusable}
      onPress={onPress}
      style={[styles.disc, { width: size, height: size, borderRadius: size / 2 }, style]}
    >
      <View
        style={[
          StyleSheet.absoluteFill,
          styles.light,
          { borderRadius: size / 2, backgroundColor: tint, boxShadow: `0 6 22 -2 ${tint}80` },
        ]}
      />
      {isBusy ? (
        <Spinner size={size * 0.46} tint={color.ink} delayMs={0} />
      ) : (
        <PlaySign isPlaying={isPlaying} iconSize={size * 0.44} tint={color.ink} />
      )}
    </Touchable>
  );
}

const styles = StyleSheet.create({
  disc: { alignItems: 'center', justifyContent: 'center' },
  light: {
    backgroundImage: 'linear-gradient(160deg, rgba(255,255,255,0.62) 0%, rgba(255,255,255,0.08) 60%)',
  },
});
