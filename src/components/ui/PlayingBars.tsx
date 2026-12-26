import { BarsView } from 'holy-player';
import { StyleSheet, View } from 'react-native';

import { isStrongPhone } from '@/lib/device';
import { usePlayer } from '@/store/player';

/** Bars jumping to the music over the cover of the song that is playing now. */
export function PlayingBars({ size, radius }: { size: number; radius: number }) {
  const isPlaying = usePlayer((state) => state.wantsToPlay);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.shade, { borderRadius: radius }]}>
      <BarsView
        isMoving={isPlaying && isStrongPhone}
        barHeight={Math.min(26, size * 0.4)}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({ shade: { backgroundColor: 'rgba(0,0,0,0.46)' } });
