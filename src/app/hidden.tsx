import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { List } from '@/components/lists/List';
import { Button } from '@/components/ui/Button';
import { Empty } from '@/components/ui/Empty';
import { Phone } from '@/components/ui/icons';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { TopBar } from '@/components/ui/TopBar';
import { TrackCover } from '@/components/ui/TrackCover';
import { useDock } from '@/hooks/useDock';
import { artistName, errorKey, useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import type { Track } from '@/providers/types';
import { showSong } from '@/services/phoneChanges';
import { usePhoneMusic } from '@/services/phoneMusic';
import { GUTTER, radius, semibold, size } from '@/theme';

/** Songs of the phone the user has taken out of the app. */
export default function HiddenScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { contentPadding } = useDock();
  const { data, isLoading } = usePhoneMusic();
  return (
    <Screen over={<TopBar title={t('hidden.title')} />}>
      <List
        data={data?.hidden}
        keyExtractor={({ id }) => id}
        contentContainerStyle={{ paddingTop: insets.top + 66, paddingBottom: contentPadding }}
        ListEmptyComponent={
          isLoading ? null : <Empty icon={Phone} title={t('hidden.empty')} hint={t('hidden.emptyHint')} />
        }
        renderItem={({ item }) => <Hidden track={item} />}
      />
    </Screen>
  );
}

function Hidden({ track }: { track: Track }) {
  const t = useT();
  const back = () => showSong(track.id).catch((error: unknown) => showToast({ key: errorKey(error) }));
  return (
    <View style={styles.row}>
      <TrackCover track={track} size={size.cover} radius={radius.cover} />
      <View style={styles.names}>
        <Text numberOfLines={1} style={styles.title}>
          {track.title}
        </Text>
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          {artistName(track, t)}
        </Text>
      </View>
      <Button title={t('hidden.back')} onPress={() => void back()} style={styles.back} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: size.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: GUTTER,
  },
  names: { flex: 1, gap: 1 },
  title: { fontWeight: semibold },
  back: { minHeight: 40 },
});
