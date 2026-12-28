import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pages } from '@/components/library/Pages';
import { PhoneSongs } from '@/components/library/PhoneSongs';
import { Playlists } from '@/components/library/Playlists';
import { Songs } from '@/components/library/Songs';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Downloaded, Heart, Import, Plus, Sync } from '@/components/ui/icons';
import { Pivots } from '@/components/ui/Pivots';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { UnderHeader } from '@/components/ui/UnderHeader';
import { downloadedTracks, likedTracks } from '@/db/library';
import { useT } from '@/i18n';
import { isComputer } from '@/lib/computer';
import { canImport } from '@/lib/device';
import { stopChoosing } from '@/store/choice';
import { openSheet } from '@/store/sheet';
import { GUTTER } from '@/theme';

type Part = 'playlists' | 'songs' | 'downloads' | 'phone';

const PARTS: readonly Part[] = ['playlists', 'songs', 'downloads', ...(isComputer ? [] : ['phone' as const])];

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
  // Songs are chosen in one list, and it has been left.
  useEffect(() => stopChoosing, [part]);
  const titles: Record<Part, string> = {
    playlists: t('library.playlists'),
    songs: t('library.liked'),
    downloads: t('library.downloads'),
    phone: t('source.local'),
  };
  return (
    <Screen melt={0}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Text variant="display" accessibilityRole="header" style={styles.fill}>
          {t('tab.library')}
        </Text>
        {canImport && (
          <IconButton
            icon={Import}
            label={t('home.import')}
            isRaised
            onPress={() => router.push('/import')}
          />
        )}
        <IconButton icon={Sync} label={t('sync.title')} isRaised onPress={() => router.push('/sync')} />
        <IconButton
          icon={Plus}
          label={t('library.newPlaylist')}
          isRaised
          onPress={() => openSheet({ kind: 'playlistName' })}
        />
      </View>
      <Pivots
        items={PARTS.map((value) => ({ value, title: titles[value] }))}
        value={part}
        onChange={setPart}
      />
      <UnderHeader>
        <Pages values={PARTS} value={part} onChange={setPart}>
          {(part) => (
            <>
              {part === 'playlists' && <Playlists />}
              {part === 'songs' && (
                <Songs
                  queryKey={['library', 'likes']}
                  load={likedTracks}
                  title={t('library.liked')}
                  icon={Heart}
                  empty={t('library.emptyLiked')}
                  hint={t(canImport ? 'library.emptyLikedHint' : 'library.emptyLikedHintTv')}
                  action={
                    canImport && (
                      <Button title={t('library.bringLiked')} onPress={() => router.push('/import')} />
                    )
                  }
                  canDownload
                />
              )}
              {part === 'downloads' && (
                <Songs
                  queryKey={['library', 'downloads']}
                  load={downloadedTracks}
                  title={t('library.downloads')}
                  icon={Downloaded}
                  empty={t('library.emptyDownloads')}
                  hint={t('library.emptyDownloadsHint')}
                  // Some may have failed, and to a new phone the library comes without its songs.
                  canDownload="missing"
                />
              )}
              {part === 'phone' && <PhoneSongs />}
            </>
          )}
        </Pages>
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
