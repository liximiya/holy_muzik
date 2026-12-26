import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { List } from '@/components/lists/List';
import { Card } from '@/components/lists/Shelf';
import { Cover } from '@/components/ui/Cover';
import { useArtistPhoto } from '@/services/artists';
import { openArtist } from '@/services/openArtist';
import { GUTTER } from '@/theme';

const SIZE = 104;
const Gap = () => <View style={{ width: 16 }} />;

export function ArtistCard({ name, size }: { name: string; size: number }) {
  const router = useRouter();
  const photo = useArtistPhoto(name);
  return (
    <Card
      title={name}
      cover={<Cover url={photo} size={size} radius={size / 2} />}
      size={size}
      isCentred
      onPress={() => openArtist({ artist: name }, router)}
    />
  );
}

/** Artists by name alone: their photos arrive as the row is scrolled. */
export function ArtistShelf({ names }: { names: readonly string[] }) {
  return (
    <View style={styles.shelf}>
      <List
        horizontal
        data={names}
        keyExtractor={(name) => name}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={Gap}
        renderItem={({ item }) => <ArtistCard name={item} size={SIZE} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  shelf: { height: SIZE + 38 },
  content: { paddingHorizontal: GUTTER, paddingTop: 6 },
});
