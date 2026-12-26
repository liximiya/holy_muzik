import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Artists } from '@/components/library/Artists';
import { PhoneSongs } from '@/components/library/PhoneSongs';
import { Playlists } from '@/components/library/Playlists';
import { Songs } from '@/components/library/Songs';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Downloaded, Heart, Import, Plus } from '@/components/ui/icons';
import { Pivots } from '@/components/ui/Pivots';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { UnderHeader } from '@/components/ui/UnderHeader';
import { downloadedTracks, likedTracks } from '@/db/library';
import { useT } from '@/i18n';
import { openSheet } from '@/store/sheet';
import { GUTTER } from '@/theme';

type Part = 'playlists' | 'songs' | 'artists' | 'downloads' | 'phone';

export default function LibraryScreen() {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { part: wanted } = useLocalSearchParams<{ part?: Part }>();
  const [part, setPart] = useState<Part>(wanted ?? 'playlists');
  // `holymuzik://library?part=songs` — from the home page and from the long press on the icon of the app.
  const [shown, setShown] = useState(wanted);
  if (wanted !== shown) {
    setShown(wanted);
    if (wanted) setPart(wanted);
  }
  // Forgotten at once: the next time the same address must work again.
  useEffect(() => {
    if (wanted) router.setParams({ part: undefined });
  }, [router, wanted]);
  const parts: { value: Part; title: string }[] = [
    { value: 'playlists', title: t('library.playlists') },
    { value: 'songs', title: t('library.liked') },
    { value: 'artists', title: t('library.artists') },
    { value: 'downloads', title: t('library.downloads') },
    { value: 'phone', title: t('source.local') },
  ];
  return (
    <Screen melt={0}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Text variant="display" accessibilityRole="header" style={styles.fill}>
          {t('tab.library')}
        </Text>
        <IconButton icon={Import} label={t('home.import')} isRaised onPress={() => router.push('/import')} />
        <IconButton
          icon={Plus}
          label={t('library.newPlaylist')}
          isRaised
          onPress={() => openSheet({ kind: 'playlistName' })}
        />
      </View>
      <Pivots items={parts} value={part} onChange={setPart} />
      <UnderHeader>
        <Animated.View key={part} entering={FadeIn.duration(220)} style={styles.fill}>
          {part === 'playlists' && <Playlists />}
          {part === 'songs' && (
            <Songs
              queryKey={['library', 'likes']}
              load={likedTracks}
              title={t('library.liked')}
              icon={Heart}
              empty={t('library.emptyLiked')}
              hint={t('library.emptyLikedHint')}
              action={<Button title={t('library.bringLiked')} onPress={() => router.push('/import')} />}
              canDownload
            />
          )}
          {part === 'artists' && <Artists />}
          {part === 'downloads' && (
            <Songs
              queryKey={['library', 'downloads']}
              load={downloadedTracks}
              title={t('library.downloads')}
              icon={Downloaded}
              empty={t('library.emptyDownloads')}
              hint={t('library.emptyDownloadsHint')}
            />
          )}
          {part === 'phone' && <PhoneSongs />}
        </Animated.View>
      </UnderHeader>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: GUTTER,
    paddingBottom: 6,
  },
});
