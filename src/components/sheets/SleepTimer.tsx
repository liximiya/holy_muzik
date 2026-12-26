import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { MenuItem } from '@/components/ui/MenuItem';
import { Text } from '@/components/ui/Text';
import { Touchable } from '@/components/ui/Touchable';
import { useT } from '@/i18n';
import { formatTime } from '@/lib/format';
import { setSleepTimer } from '@/services/player/controller';
import { usePlayer } from '@/store/player';
import { closeSheet } from '@/store/sheet';

import { sheetStyles } from './styles';

const MINUTES = [10, 20, 30, 45, 60, 90];

function Countdown({ until }: { until: number }) {
  const t = useT();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <View style={sheetStyles.title}>
      <Text tone="secondary">{t('player.sleepLeft')}</Text>
      <Text variant="display" style={styles.left}>
        {formatTime(until - now)}
      </Text>
    </View>
  );
}

export function SleepTimer() {
  const t = useT();
  const sleepAt = usePlayer((state) => state.sleepAt);
  const sleepsAtEnd = usePlayer((state) => state.sleepsAtEnd);
  const choose = (value: number | 'end-of-track' | null) => () => {
    closeSheet();
    void setSleepTimer(value);
  };
  return (
    <>
      <Text variant="title" style={sheetStyles.title}>
        {t('player.sleep')}
      </Text>
      {sleepAt > 0 && <Countdown until={sleepAt} />}
      <View style={styles.numbers}>
        {MINUTES.map((minutes) => (
          <Touchable
            key={minutes}
            accessibilityLabel={t('player.sleepMinutes', { count: minutes })}
            pressedScale={0.9}
            onPress={choose(minutes)}
            style={styles.number}
          >
            <Text variant="display">{minutes}</Text>
            <Text variant="caption" tone="secondary">
              {t('player.minutes')}
            </Text>
          </Touchable>
        ))}
      </View>
      <MenuItem title={t('player.sleepEnd')} isSelected={sleepsAtEnd} onPress={choose('end-of-track')} />
      {(sleepAt > 0 || sleepsAtEnd) && <MenuItem title={t('player.sleepOff')} onPress={choose(null)} />}
    </>
  );
}

const styles = StyleSheet.create({
  left: { fontVariant: ['tabular-nums'] },
  numbers: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 10, paddingBottom: 8 },
  number: { width: '33.33%', height: 92, alignItems: 'center', justifyContent: 'center' },
});
