import { useQuery } from '@tanstack/react-query';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { List } from '@/components/lists/List';
import { Button } from '@/components/ui/Button';
import { Cover } from '@/components/ui/Cover';
import { Empty } from '@/components/ui/Empty';
import { Ban } from '@/components/ui/icons';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { TopBar } from '@/components/ui/TopBar';
import { allOpinions, type Opinion } from '@/db/taste';
import { useDock } from '@/hooks/useDock';
import { useT } from '@/i18n';
import { useArtistPhoto } from '@/services/artists';
import { takeBack } from '@/services/taste/opinions';
import { GUTTER, radius, semibold, size } from '@/theme';

/** Songs and artists the user has asked not to be offered. */
export default function RefusedScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { contentPadding } = useDock();
  const { data } = useQuery({
    queryKey: ['library', 'mixes', 'refused'],
    queryFn: async () => (await allOpinions()).filter(({ verdict }) => verdict === 'never'),
  });
  return (
    <Screen over={<TopBar title={t('settings.refused')} />}>
      <List
        data={data}
        keyExtractor={({ id }) => id}
        contentContainerStyle={{ paddingTop: insets.top + 66, paddingBottom: contentPadding }}
        ListEmptyComponent={
          data && <Empty icon={Ban} title={t('refuse.empty')} hint={t('refuse.emptyHint')} />
        }
        renderItem={({ item }) => <Refused item={item} />}
      />
    </Screen>
  );
}

function Refused({ item: { id, name, artworkUrl } }: { item: Opinion }) {
  const t = useT();
  const isArtist = id.startsWith('artist:');
  return (
    <View style={styles.row}>
      {isArtist ? (
        <Photo name={name} url={artworkUrl} />
      ) : (
        <Cover url={artworkUrl} size={size.cover} radius={radius.cover} />
      )}
      <Text numberOfLines={2} style={styles.name}>
        {name}
      </Text>
      <Button title={t('refuse.takeBack')} onPress={() => void takeBack(id)} style={styles.back} />
    </View>
  );
}

/** Whoever was refused from the menu of a song has come without a photo. */
function Photo({ name, url }: { name: string; url: string | null }) {
  const found = useArtistPhoto(name);
  return <Cover url={url ?? found} size={size.cover} isFace />;
}

const styles = StyleSheet.create({
  row: {
    minHeight: size.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: GUTTER,
  },
  name: { flex: 1, fontWeight: semibold },
  back: { minHeight: 40 },
});
