import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/Appear';
import { Glass } from '@/components/ui/Glass';
import { IconButton } from '@/components/ui/IconButton';
import { Close } from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import { useLook } from '@/services/player/look';
import { radius } from '@/theme';

import { useShell } from './state';
import { useWords } from './words';

const close = () => useShell.setState({ panel: null });

/** A piece of glass in the middle of the window, over everything else. */
export function Panel({
  title,
  width,
  children,
  aside,
}: {
  title: string;
  width: number;
  children: ReactNode;
  aside?: ReactNode;
}) {
  const words = useWords();
  const surface = useLook((state) => state.surface);
  return (
    <View style={[StyleSheet.absoluteFill, styles.place]}>
      <Pressable
        accessibilityLabel={words.close}
        focusable={false}
        onPress={close}
        style={[StyleSheet.absoluteFill, styles.shade]}
      />
      <Appear y={14} duration={220} style={[styles.panel, { width }]}>
        <Glass radius={radius.sheet} isOver tint={surface} depth={0.58} milk={0.1} blur={26} />
        <View style={styles.top}>
          <Text variant="title" style={styles.title}>
            {title}
          </Text>
          {aside}
          <IconButton icon={Close} label={words.close} iconSize={20} onPress={close} />
        </View>
        {children}
      </Appear>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { alignItems: 'center', justifyContent: 'center', zIndex: 30 },
  shade: { backgroundColor: 'rgba(0,0,0,0.42)' },
  panel: { maxWidth: '94%', maxHeight: '88%', paddingHorizontal: 26, paddingTop: 14, paddingBottom: 26 },
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 48, marginRight: -12, marginBottom: 10 },
  title: { flex: 1 },
});
