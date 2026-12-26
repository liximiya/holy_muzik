import { useQuery } from '@tanstack/react-query';
import { StyleSheet, View } from 'react-native';

import { ArtistCard } from '@/components/home/ArtistShelf';
import { List } from '@/components/lists/List';
import { Empty } from '@/components/ui/Empty';
import { Person } from '@/components/ui/icons';
import { favouriteArtists } from '@/db/library';
import { useDock, useRoom } from '@/hooks/useDock';
import { useT } from '@/i18n';
import { GUTTER } from '@/theme';

/** Everybody the user listens to, the closest first. */
export function Artists() {
  const t = useT();
  const { width } = useRoom();
  const { contentPadding } = useDock();
  const { data, isSuccess } = useQuery({
    queryKey: ['library', 'history', 'artists', 200],
    queryFn: () => favouriteArtists(200),
  });
  const columns = Math.max(3, Math.floor(width / 160));
  const cell = (width - GUTTER * 2) / columns;
  return (
    <List
      key={columns}
      data={data}
      numColumns={columns}
      keyExtractor={({ name }) => name}
      contentContainerStyle={[styles.grid, { paddingBottom: contentPadding }]}
      ListEmptyComponent={
        isSuccess ? (
          <Empty icon={Person} title={t('library.noArtists')} hint={t('library.noArtistsHint')} />
        ) : null
      }
      renderItem={({ item }) => (
        <View style={[styles.cell, { width: cell }]}>
          <ArtistCard name={item.name} size={cell - 16} />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  grid: { paddingHorizontal: GUTTER, paddingTop: 10 },
  cell: { alignItems: 'center', paddingBottom: 18 },
});
