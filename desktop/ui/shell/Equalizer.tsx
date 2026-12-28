import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { useT } from '@/i18n';
import { useLook } from '@/services/player/look';
import { color } from '@/theme';

import { BANDS, getEqualizer, setEqualizer, type Equalizer as Values } from '../holy-player/sound';
import { Panel } from './Panel';
import { useWords } from './words';

const MOST = 12;
const HEIGHT = 200;

const nameOf = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : String(hz));

/** Seven columns of sound. A double click puts one of them back to the middle. */
export function Equalizer() {
  const t = useT();
  const words = useWords();
  const [values, setValues] = useState(getEqualizer);
  const change = (next: Values) => {
    setValues(next);
    setEqualizer(next);
  };
  const setBand = (index: number, gain: number) =>
    change({ isOn: true, gains: values.gains.map((value, at) => (at === index ? gain : value)) });
  return (
    <Panel
      title={t('settings.equalizer')}
      width={560}
      aside={
        <>
          <Choice
            title={words.isOn}
            isOn={values.isOn}
            onPress={() => change({ ...values, isOn: !values.isOn })}
          />
          <Choice title={words.flat} onPress={() => change({ ...values, gains: BANDS.map(() => 0) })} />
        </>
      }
    >
      <View style={[styles.bands, !values.isOn && styles.off]}>
        {BANDS.map((hz, index) => (
          <Band
            key={hz}
            name={nameOf(hz)}
            gain={values.gains[index] ?? 0}
            onChange={(gain) => setBand(index, gain)}
          />
        ))}
      </View>
    </Panel>
  );
}

function Choice({ title, isOn = false, onPress }: { title: string; isOn?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.choice, isOn && styles.chosen]}>
      <Text variant="label" style={isOn && { color: color.ink }}>
        {title}
      </Text>
    </Pressable>
  );
}

function Band({ name, gain, onChange }: { name: string; gain: number; onChange: (gain: number) => void }) {
  const halo = useLook((state) => state.halo);
  const part = (gain + MOST) / (MOST * 2);
  const at = (event: React.PointerEvent<HTMLDivElement>) => {
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const place = 1 - Math.min(1, Math.max(0, (event.clientY - top) / height));
    onChange(Math.round((place * 2 - 1) * MOST));
  };
  const step = (by: number) => onChange(Math.min(MOST, Math.max(-MOST, gain + by)));
  return (
    <View style={styles.band}>
      <Text variant="caption" tone="secondary">
        {gain > 0 ? `+${gain}` : gain}
      </Text>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`${name} Hz`}
        aria-valuemin={-MOST}
        aria-valuemax={MOST}
        aria-valuenow={gain}
        style={{ position: 'relative', width: 44, height: HEIGHT, cursor: 'pointer', touchAction: 'none' }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          at(event);
        }}
        onPointerMove={(event) => event.buttons === 1 && at(event)}
        onDoubleClick={() => onChange(0)}
        onWheel={({ deltaY }) => step(deltaY < 0 ? 1 : -1)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          step(event.key === 'ArrowUp' ? 1 : -1);
        }}
      >
        <div style={{ ...LINE, height: '100%', background: color.faint }} />
        <div style={{ ...LINE, height: `${part * 100}%`, background: color.text }} />
        <div
          style={{
            position: 'absolute',
            left: 15,
            bottom: `calc(${part * 100}% - 7px)`,
            width: 14,
            height: 14,
            borderRadius: 7,
            background: color.text,
            boxShadow: `0 0 14px 3px ${halo}`,
          }}
        />
      </div>
      <Text variant="caption" tone="secondary">
        {name}
      </Text>
    </View>
  );
}

const LINE = { position: 'absolute', left: 20, bottom: 0, width: 4, borderRadius: 2 } as const;

const styles = StyleSheet.create({
  bands: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 8 },
  off: { opacity: 0.45 },
  band: { alignItems: 'center', gap: 12 },
  choice: {
    height: 36,
    paddingHorizontal: 14,
    marginRight: 8,
    borderRadius: 18,
    justifyContent: 'center',
    backgroundColor: color.control,
  },
  chosen: { backgroundColor: color.text },
});
