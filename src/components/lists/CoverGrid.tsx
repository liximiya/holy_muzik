import type { ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';

import { Cover } from '@/components/ui/Cover';
import { useDock, useRoom } from '@/hooks/useDock';
import { GUTTER, radius } from '@/theme';

import { List } from './List';
import { Card } from './Shelf';

const GAP = 16;

export interface GridItem {
  key: string;
  title: string;
  subtitle?: string;
  artworkUrl?: string | null;
  onPress: () => void;
  onLongPress?: () => void;
}

interface Props {
  items: readonly GridItem[] | undefined;
  header?: ReactElement;
  empty: ReactElement | null;
  onScroll?: (offset: number) => void;
}

/** Playlists as large covers side by side: two on a phone, more on a tablet. */
export function CoverGrid({ items, header, empty, onScroll }: Props) {
  const { width } = useRoom();
  const { contentPadding } = useDock();
  const columns = Math.max(2, Math.floor(width / 210));
  const size = (width - GUTTER * 2 - GAP * (columns - 1)) / columns;
  return (
    <List
      key={columns}
      data={items}
      numColumns={columns}
      keyExtractor={({ key }) => key}
      contentContainerStyle={{ paddingHorizontal: GUTTER, paddingTop: 10, paddingBottom: contentPadding }}
      ListHeaderComponent={header && <View style={styles.header}>{header}</View>}
      ListEmptyComponent={empty}
      onScroll={onScroll && (({ nativeEvent }) => onScroll(nativeEvent.contentOffset.y))}
      renderItem={({ item, index }) => (
        <View style={[styles.cell, { paddingLeft: ((index % columns) * GAP) / columns }]}>
          <Card
            title={item.title}
            subtitle={item.subtitle}
            cover={<Cover url={item.artworkUrl ?? null} size={size} radius={radius.tile} />}
            size={size}
            onPress={item.onPress}
            onLongPress={item.onLongPress}
          />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  cell: { paddingBottom: 22 },
  // It has margins of its own.
  header: { marginHorizontal: -GUTTER },
});
