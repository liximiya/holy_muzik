import { StyleSheet, View } from 'react-native';

import { useActiveLine } from '@/components/player/useActiveLine';
import { Button } from '@/components/ui/Button';
import { MenuItem } from '@/components/ui/MenuItem';
import { Text } from '@/components/ui/Text';
import { useLanguage, useT } from '@/i18n';
import { formatDecimal } from '@/lib/format';
import { useLyrics } from '@/services/lyrics';
import type { LyricLine } from '@/services/lyrics/lrc';
import { moveWords } from '@/services/lyrics/moveWords';
import { useCurrentTrack } from '@/store/player';

import { sheetStyles } from './styles';

/** Seconds. */
const STEPS = [-1, -0.2, 0.2, 1];
const FARTHEST_MS = 60_000;
const NO_LINES: LyricLine[] = [];

/** The words of the song that is playing hurry or are late: they are moved until they are in time with it. */
export function MoveWords() {
  const t = useT();
  const language = useLanguage();
  const track = useCurrentTrack();
  const { lyrics, shiftMs } = useLyrics(track);
  const lines = lyrics?.lines ?? NO_LINES;
  const active = useActiveLine(lines, true);
  if (!track) return null;

  const move = (toMs: number) => {
    const shift = Math.max(-FARTHEST_MS, Math.min(FARTHEST_MS, toMs));
    void moveWords(track, shift).catch(() => undefined);
  };
  const seconds = formatDecimal(Math.abs(shiftMs) / 1000, language);
  return (
    <>
      <Text variant="title" style={sheetStyles.title}>
        {t('lyrics.move')}
      </Text>
      <View style={styles.lines} accessibilityLiveRegion="polite">
        <Text numberOfLines={2} style={styles.line}>
          {lines[active]?.text || '♪'}
        </Text>
        <Text tone="tertiary" numberOfLines={1}>
          {lines[active + 1]?.text ?? ''}
        </Text>
      </View>
      <View style={styles.steps}>
        {STEPS.map((step) => {
          const size = formatDecimal(Math.abs(step), language);
          return (
            <Button
              key={step}
              title={`${step > 0 ? '+' : '−'}${size}`}
              accessibilityLabel={t(step > 0 ? 'lyrics.later' : 'lyrics.sooner', { seconds: size })}
              onPress={() => move(shiftMs + step * 1000)}
              style={styles.step}
            />
          );
        })}
      </View>
      <Text variant="caption" tone="secondary" align="center" style={styles.note}>
        {shiftMs === 0
          ? t('lyrics.moveHint')
          : t(shiftMs > 0 ? 'lyrics.later' : 'lyrics.sooner', { seconds })}
      </Text>
      <MenuItem title={t('lyrics.asItWas')} disabled={shiftMs === 0} onPress={() => move(0)} />
    </>
  );
}

const styles = StyleSheet.create({
  // Always as tall as two lines and one more: the buttons must not run away from under the finger.
  // For the same reason there is always a way back, even when there is nowhere to go back to.
  lines: { height: 104, paddingHorizontal: 22, gap: 6 },
  line: { fontSize: 25, lineHeight: 32, fontWeight: '700', letterSpacing: -0.5 },
  steps: { flexDirection: 'row', gap: 10, paddingHorizontal: 22, paddingTop: 8 },
  step: { flex: 1, paddingHorizontal: 8 },
  note: { paddingHorizontal: 22, paddingTop: 14, paddingBottom: 10 },
});
