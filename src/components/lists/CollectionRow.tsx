import { useRouter } from 'expo-router';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Cover } from '@/components/ui/Cover';
import { Text } from '@/components/ui/Text';
import { useT } from '@/i18n';
import { sourceName } from '@/i18n/sourceName';
import type { CollectionSummary } from '@/providers/types';
import { openCollection } from '@/services/openArtist';
import { color, GUTTER, radius, semibold, size } from '@/theme';

interface Props {
  item: CollectionSummary;
  onOpen?: () => void;
}

/** An album, artist or playlist found on one of the services. */
export const CollectionRow = memo(function CollectionRow({ item, onOpen }: Props) {
  const t = useT();
  const router = useRouter();
  // A service makes playlists of its own too, and its name is needed only once.
  const details = [...new Set([...(item.subtitle ?? '').split(' · '), sourceName(item.source, t)])]
    .filter(Boolean)
    .join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.title}, ${details}`}
      android_ripple={{ color: color.pressed }}
      onPress={() => {
        onOpen?.();
        openCollection(item, router);
      }}
      style={styles.row}
    >
      <Cover
        url={item.artworkUrl ?? null}
        size={size.cover + 6}
        radius={radius.cover}
        isFace={item.kind === 'artist'}
      />
      <View style={styles.names}>
        <Text numberOfLines={1} style={styles.title}>
          {item.title}
        </Text>
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          {details}
        </Text>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    height: size.row + 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: GUTTER,
  },
  names: { flex: 1, gap: 2 },
  title: { fontWeight: semibold },
});
