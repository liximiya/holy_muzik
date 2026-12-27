import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PlayDisc } from '@/components/ui/PlayDisc';
import { Text } from '@/components/ui/Text';
import { BELOW_BAR } from '@/components/ui/TopBar';
import { useT } from '@/i18n';
import { GUTTER } from '@/theme';

interface Props {
  title: string;
  /** A quiet line under the title. */
  note?: string;
  tint?: string;
  isPlaying: boolean;
  isBusy?: boolean;
  /** Undefined if there is nothing to play. */
  onPress: (() => void) | undefined;
}

/** The beginning of a page that has no cover of its own: its name on its colours, and the button that starts it. */
export function LightHeader({ title, note, tint, isPlaying, isBusy, onPress }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + BELOW_BAR + 44 }]}>
      <View style={styles.names}>
        <Text accessibilityRole="header" numberOfLines={2} adjustsFontSizeToFit style={styles.title}>
          {title}
        </Text>
        <Text tone="secondary">{note}</Text>
      </View>
      {onPress && (
        <PlayDisc
          isFirst
          size={68}
          label={`${t('collection.play')}: ${title}`}
          isPlaying={isPlaying}
          isBusy={isBusy}
          tint={tint}
          onPress={onPress}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 16,
    paddingHorizontal: GUTTER,
    paddingBottom: 26,
  },
  names: { flex: 1, gap: 6 },
  title: { fontSize: 46, lineHeight: 52, fontWeight: '700', letterSpacing: -1.6 },
});
