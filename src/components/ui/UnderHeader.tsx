import { CurtainView } from 'holy-player';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

/** The part of a page below a heading that stays: what scrolls melts away there instead of being cut. */
export function UnderHeader({ children }: { children: ReactNode }) {
  return (
    <View style={styles.part}>
      {children}
      <CurtainView pointerEvents="none" whole={0} style={styles.edge} />
    </View>
  );
}

const styles = StyleSheet.create({
  part: { flex: 1, overflow: 'hidden' },
  edge: { position: 'absolute', left: 0, right: 0, top: 0, height: 22 },
});
