import { memo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Slider } from '@/components/ui/Slider';
import { Text } from '@/components/ui/Text';
import { useT } from '@/i18n';
import { formatTime } from '@/lib/format';
import { seekTo } from '@/services/player/controller';
import { useLook } from '@/services/player/look';
import { usePosition } from '@/services/player/position';
import { usePlayer } from '@/store/player';

/** One press of an arrow. */
const STEP_MS = 10_000;

export const SeekBar = memo(function SeekBar({ isActive }: { isActive: boolean }) {
  const t = useT();
  const halo = useLook((state) => state.halo);
  const durationMs = usePlayer((state) => state.durationMs);
  const position = usePosition(isActive);
  const [preview, setPreview] = useState<number | null>(null);
  const shown = preview === null ? position : preview * durationMs;
  return (
    <View>
      <Slider
        value={durationMs > 0 ? Math.min(1, position / durationMs) : 0}
        label={t('player.position')}
        describe={(value) => formatTime(value * durationMs)}
        step={durationMs > 0 ? Math.min(0.1, STEP_MS / durationMs) : undefined}
        glow={halo}
        onPreview={setPreview}
        onChange={(value) => void seekTo(value * durationMs)}
      />
      <View style={styles.times}>
        <Text variant="caption" tone="secondary" style={styles.time}>
          {formatTime(shown)}
        </Text>
        <Text variant="caption" tone="secondary" style={styles.time}>
          −{formatTime(Math.max(0, durationMs - shown))}
        </Text>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -5 },
  time: { fontVariant: ['tabular-nums'] },
});
