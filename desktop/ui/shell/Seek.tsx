import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Slider } from '@/components/ui/Slider';
import { Text } from '@/components/ui/Text';
import { useT } from '@/i18n';
import { formatTime } from '@/lib/format';
import { seekTo } from '@/services/player/controller';
import { useLook } from '@/services/player/look';
import { usePosition } from '@/services/player/position';
import { usePlayer } from '@/store/player';

/** The way through the song, with the time at both its ends. */
export function Seek({ isActive }: { isActive: boolean }) {
  const t = useT();
  const halo = useLook((state) => state.halo);
  const durationMs = usePlayer((state) => state.durationMs);
  const position = usePosition(isActive);
  const [preview, setPreview] = useState<number | null>(null);
  return (
    <View style={styles.row}>
      <Text variant="caption" tone="secondary" style={[styles.number, styles.start]}>
        {formatTime(preview === null ? position : preview * durationMs)}
      </Text>
      <View style={styles.line}>
        <Slider
          value={durationMs > 0 ? Math.min(1, position / durationMs) : 0}
          label={t('player.position')}
          describe={(value) => formatTime(value * durationMs)}
          glow={halo}
          onPreview={setPreview}
          onChange={(value) => void seekTo(value * durationMs)}
        />
      </View>
      <Text variant="caption" tone="secondary" style={styles.number}>
        {formatTime(durationMs)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  line: { flex: 1 },
  number: { fontVariant: ['tabular-nums'], minWidth: 36 },
  start: { textAlign: 'right' },
});
