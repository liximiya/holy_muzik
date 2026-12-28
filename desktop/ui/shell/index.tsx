import { QueryClientProvider } from '@tanstack/react-query';
import HolyPlayer from 'holy-player';
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Appear } from '@/components/ui/Appear';
import { Glass } from '@/components/ui/Glass';
import { Volume } from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import { useLanguage } from '@/i18n';
import { queryClient } from '@/lib/queryClient';
import { PHONE_KEY } from '@/services/phoneMusic';
import { useLook } from '@/services/player/look';
import { useSettings } from '@/store/settings';
import { color } from '@/theme';

import { holy } from '../bridge';
import { listenToDrops } from './drop';
import { Equalizer } from './Equalizer';
import { Keys } from './Keys';
import { listenToKeys } from './hotkeys';
import { Mini } from './Mini';
import { Singer } from './Singer';
import { useShell } from './state';
import { listenToMouse } from './tips';
import { useWords } from './words';

/** What a window has and a phone does not: it lies over the pages and lives beside them. */
export function openShell(): void {
  const place = document.createElement('div');
  place.id = 'shell';
  Object.assign(place.style, { position: 'fixed', inset: '0', zIndex: '30', pointerEvents: 'none' });
  const bar = document.createElement('div');
  bar.id = 'bar';
  document.body.append(place, bar);
  createRoot(place).render(
    <QueryClientProvider client={queryClient}>
      <Shell />
    </QueryClientProvider>,
  );
}

function Shell() {
  const { panel, isMini, isDropping } = useShell();
  const language = useLanguage();
  const isAuto = useSettings((state) => state.autoUpdate);
  useEffect(() => holy.tell('player:shown', { language }), [language]);
  useEffect(() => holy.tell('update:auto', isAuto), [isAuto]);
  useEffect(() => {
    const equalizer = HolyPlayer.addListener('openEqualizer' as 'onHeavy', () =>
      useShell.setState({ panel: 'equalizer' }),
    );
    const stops = [
      listenToKeys(),
      listenToDrops(),
      listenToMouse(),
      () => equalizer.remove(),
      holy.on('window:mini', (isSmall: boolean) => useShell.setState({ isMini: isSmall, panel: null })),
      holy.on('music:changed', () => void queryClient.invalidateQueries({ queryKey: PHONE_KEY })),
    ];
    // What the app was opened with has been waiting for this.
    holy.tell('window:ready');
    return () => stops.forEach((stop) => stop());
  }, []);
  return (
    <GestureHandlerRootView pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Loudness />
      <Singer />
      {isDropping && <Drop />}
      {panel === 'keys' && <Keys />}
      {panel === 'equalizer' && <Equalizer />}
      {isMini && <Mini />}
    </GestureHandlerRootView>
  );
}

/** The volume, for a moment after a key has changed it. */
function Loudness() {
  const loudness = useShell((state) => state.loudness);
  const surface = useLook((state) => state.surface);
  useEffect(() => {
    if (!loudness) return;
    const timer = setTimeout(() => useShell.setState({ loudness: null }), 1300);
    return () => clearTimeout(timer);
  }, [loudness]);
  if (!loudness) return null;
  return (
    <View pointerEvents="none" style={styles.top}>
      <Appear y={-16} duration={180} style={styles.loudness}>
        <Glass radius={23} isOver tint={surface} depth={0.5} />
        <Volume size={20} />
        <View style={styles.rail}>
          <View style={[styles.fill, { width: `${loudness.value * 100}%` }]} />
        </View>
        <Text variant="label" align="center" style={styles.number}>
          {Math.round(loudness.value * 100)}
        </Text>
      </Appear>
    </View>
  );
}

function Drop() {
  const words = useWords();
  const halo = useLook((state) => state.halo);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.drop]}>
      <View style={[styles.frame, { borderColor: halo }]}>
        <Text variant="display">{words.drop}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', top: 46, left: 0, right: 0, alignItems: 'center' },
  loudness: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 46, paddingHorizontal: 18 },
  rail: { width: 160, height: 4, borderRadius: 2, backgroundColor: color.faint, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: color.text },
  number: { width: 32, fontVariant: ['tabular-nums'] },
  drop: { backgroundColor: 'rgba(11,9,12,0.88)', padding: 28 },
  frame: {
    flex: 1,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
