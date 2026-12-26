import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Glass } from '@/components/ui/Glass';
import { ChevronRight } from '@/components/ui/icons';
import { ServiceMark } from '@/components/ui/ServiceMark';
import { Text } from '@/components/ui/Text';
import { useT, type MessageKey } from '@/i18n';
import { sourceName } from '@/i18n/sourceName';
import type { OpenProfile } from '@/services/import/favourites';
import { color, radius } from '@/theme';

const PLAYERS: readonly { from: 'spotify' | OpenProfile; hint: MessageKey }[] = [
  { from: 'spotify', hint: 'likes.bySignIn' },
  { from: 'soundcloud', hint: 'likes.byName' },
  { from: 'yandex', hint: 'likes.byLogin' },
  { from: 'deezer', hint: 'likes.byName' },
];

/** The lazy way: everything one has ever liked in another player, at once. */
export function FavouritesCard() {
  const t = useT();
  const router = useRouter();
  return (
    <View style={styles.card}>
      <Glass />
      <View style={styles.heading}>
        <Text variant="heading">{t('import.likesTitle')}</Text>
        <Text variant="caption" tone="secondary">
          {t('import.likesText')}
        </Text>
      </View>
      {PLAYERS.map(({ from, hint }) => (
        <Pressable
          key={from}
          accessibilityRole="button"
          android_ripple={{ color: color.pressed }}
          onPress={() => router.push({ pathname: '/likes', params: { from } })}
          style={styles.row}
        >
          <ServiceMark service={from} size={46} />
          <View style={styles.names}>
            <Text numberOfLines={1}>{sourceName(from, t)}</Text>
            <Text variant="caption" tone="secondary" numberOfLines={1}>
              {t(hint)}
            </Text>
          </View>
          <ChevronRight size={20} color={color.tertiary} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // The ripple of a row must not run out of the round corners.
  card: { paddingTop: 18, paddingBottom: 8, borderRadius: radius.card, overflow: 'hidden' },
  heading: { gap: 6, paddingHorizontal: 18, paddingBottom: 8 },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18 },
  names: { flex: 1, gap: 1 },
});
