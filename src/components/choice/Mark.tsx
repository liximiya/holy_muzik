import { StyleSheet, View } from 'react-native';
import Animated, { css, cubicBezier } from 'react-native-reanimated';

import { Check } from '@/components/ui/icons';
import { color, size } from '@/theme';

const SIDE = 25;

/** At the end of a row while songs are being chosen: an empty ring, or a light with a tick. */
export function Mark({ isChosen }: { isChosen: boolean }) {
  return (
    <View style={styles.place}>
      <View style={styles.ring} />
      <Animated.View style={[styles.light, marks.light, isChosen ? marks.on : marks.off]}>
        <Check size={16} color={color.ink} strokeWidth={3} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { width: size.touch, height: size.touch, alignItems: 'center', justifyContent: 'center' },
  ring: { width: SIDE, height: SIDE, borderRadius: SIDE / 2, borderWidth: 1.6, borderColor: color.faint },
  light: {
    position: 'absolute',
    width: SIDE,
    height: SIDE,
    borderRadius: SIDE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.text,
  },
});

const marks = css.create({
  light: {
    transitionProperty: ['opacity', 'transform'],
    transitionDuration: 220,
    transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
  },
  on: { opacity: 1, transform: [{ scale: 1 }] },
  off: { opacity: 0, transform: [{ scale: 0.5 }] },
});
