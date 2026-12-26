import { GlassView } from 'holy-player';
import { memo } from 'react';
import { processColor, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { useRealBlur } from '@/hooks/useGlass';
import { withOpacity } from '@/lib/color';
import { radius as radii } from '@/theme';

interface Props {
  radius?: number;
  /** Lies over something that moves, not over plain colour, and shows it bent and melted. */
  isOver?: boolean;
  /** The colour of the glass itself, as #RRGGBB. */
  tint?: string;
  /** How much of that colour there is. Where the glass cannot melt what is behind it, there is more. */
  depth?: number;
  milk?: number;
  rim?: number;
  blur?: number;
  isStanding?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Nothing can be read over a list that shines through, unless the list is melted. */
const DENSE = 0.985;

/** A piece of glass that fills its parent. Everything else on a page lies on glass or on colour. */
export const Glass = memo(function Glass({
  radius = radii.card,
  isOver = false,
  tint,
  depth = 0.3,
  milk = 0.12,
  rim = 1,
  blur = 14,
  isStanding = false,
  style,
}: Props) {
  const isReal = useRealBlur() && isOver;
  const opacity = isOver && !isReal ? DENSE : depth;
  return (
    <GlassView
      pointerEvents="none"
      radius={radius}
      isReal={isReal}
      tint={processColor(tint ? withOpacity(tint, opacity) : 'transparent')}
      milk={milk}
      rim={rim}
      blur={blur}
      isStanding={isStanding}
      style={[StyleSheet.absoluteFill, style]}
    />
  );
});
