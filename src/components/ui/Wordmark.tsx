import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useLook } from '@/services/player/look';
import { color } from '@/theme';

import { Halo } from './Halo';
import { HOLY, HOLY_BOX } from './letters';

const [LEFT, TOP, RIGHT, BOTTOM] = HOLY_BOX;
const ASPECT = (RIGHT - LEFT) / (BOTTOM - TOP);

/** The name of the app in its own letters, with the light over the «l». */
export function Wordmark({ height = 40 }: { height?: number }) {
  const halo = useLook((state) => state.halo);
  const width = height * ASPECT;
  return (
    <View
      accessible
      focusable={false}
      accessibilityRole="header"
      accessibilityLabel="Holy"
      style={{ width, height }}
    >
      <Svg width={width} height={height} viewBox={`${LEFT} ${TOP} ${RIGHT - LEFT} ${BOTTOM - TOP}`}>
        <Path d={HOLY} fill={color.text} />
      </Svg>
      <Halo
        width={height * 0.52}
        thickness={1.6}
        reach={height * 0.2}
        tint={halo}
        isStill
        style={[styles.halo, { left: width * 0.6, top: -height * 0.17 }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({ halo: { position: 'absolute' } });
