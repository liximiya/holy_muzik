import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Glass } from '@/components/ui/Glass';
import { useLook } from '@/services/player/look';
import { radius } from '@/theme';

/** A piece of glass that hangs over the pages, in the colours of the song. */
export function Drop({ children, corner = radius.dock }: { children: ReactNode; corner?: number }) {
  const surface = useLook((state) => state.surface);
  return (
    <>
      <View style={[StyleSheet.absoluteFill, styles.shadow, { borderRadius: corner }]} pointerEvents="none" />
      <Glass isOver radius={corner} tint={surface} depth={0.36} milk={0.1} />
      {children}
    </>
  );
}

const styles = StyleSheet.create({
  shadow: { boxShadow: '0 8 26 0 rgba(0,0,0,0.34)' },
});
