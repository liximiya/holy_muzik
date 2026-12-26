import { StyleSheet, View } from 'react-native';

import { color, GUTTER, radius, size } from '@/theme';

/** Shapes of the coming rows. They stand still: an endless shimmer is work for the processor. */
export function RowPlaceholders({ count = 8 }: { count?: number }) {
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.row, { opacity: 1 - i / (count + 1) }]}>
          <View style={styles.cover} />
          <View style={styles.lines}>
            <View style={[styles.line, { width: `${62 - ((i * 13) % 27)}%` }]} />
            <View style={[styles.line, styles.short, { width: `${38 - ((i * 7) % 15)}%` }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { height: size.row, flexDirection: 'row', alignItems: 'center', paddingHorizontal: GUTTER, gap: 14 },
  cover: {
    width: size.cover,
    height: size.cover,
    borderRadius: radius.cover,
    backgroundColor: color.control,
  },
  lines: { flex: 1, gap: 8 },
  line: { height: 12, borderRadius: 6, backgroundColor: color.control },
  short: { height: 10, backgroundColor: color.pressed },
});
