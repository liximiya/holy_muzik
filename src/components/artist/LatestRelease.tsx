import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Cover } from '@/components/ui/Cover';
import { SectionTitle } from '@/components/ui/Section';
import { Text } from '@/components/ui/Text';
import { Touchable } from '@/components/ui/Touchable';
import { useLanguage, useT } from '@/i18n';
import { formatDate } from '@/lib/format';
import type { Release } from '@/providers/types';
import { openCollection } from '@/services/openArtist';
import { GUTTER, radius } from '@/theme';

const COVER = 112;

/** What they have put out last, larger than the rest. */
export function LatestRelease({ release }: { release: Release }) {
  const t = useT();
  const language = useLanguage();
  const router = useRouter();
  const day = release.date.length > 4 ? formatDate(new Date(`${release.date}T12:00:00`), language) : '';
  const year = release.date.slice(0, 4);
  const details = [
    t(release.type === 'single' ? 'artist.single' : 'artist.album'),
    release.type === 'album' && release.trackCount ? t('common.tracks', { count: release.trackCount }) : '',
  ];
  return (
    <View>
      <SectionTitle title={t('artist.latest')} />
      <Touchable
        accessibilityLabel={`${release.title}, ${day} ${year}`}
        onPress={() => openCollection(release, router)}
        style={styles.row}
      >
        <Cover url={release.artworkUrl ?? null} size={COVER} radius={radius.tile} />
        <View style={styles.names}>
          <Text variant="title" numberOfLines={2}>
            {release.title}
          </Text>
          <Text variant="caption" tone="secondary">
            {[day, year].filter(Boolean).join(' ')}
          </Text>
          <Text variant="caption" tone="secondary">
            {details.filter(Boolean).join(' · ')}
          </Text>
        </View>
      </Touchable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: GUTTER, paddingVertical: 4 },
  names: { flex: 1, gap: 3 },
});
