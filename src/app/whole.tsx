import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Gathering } from '@/components/import/Gathering';
import { SpotifyPage } from '@/components/import/SpotifyPage';
import { TopBar } from '@/components/lists/TrackListScreen';
import { Failure } from '@/components/ui/Failure';
import { Glass } from '@/components/ui/Glass';
import { Screen } from '@/components/ui/Screen';
import { useT } from '@/i18n';
import { ProviderError } from '@/providers/types';
import { saveWhole } from '@/services/import/favourites';
import { playlistPage, type Reading, type Songs } from '@/services/import/spotifyPage';
import { GUTTER, radius } from '@/theme';

type Params = { id: string; title: string; cover?: string };

/** Spotify gives an app only the first hundred songs of a playlist, and its own page shows them all. */
export default function WholePlaylistScreen() {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const { id, title, cover } = useLocalSearchParams<Params>();
  const [reading, setReading] = useState<Reading | null>(null);
  const [error, setError] = useState<unknown>(null);

  const save = async ({ tracks }: Songs) => {
    try {
      const saved = await saveWhole(
        { source: 'spotify', kind: 'playlist', sourceId: id },
        title,
        cover,
        tracks,
      );
      router.replace({ pathname: '/playlist/[id]', params: { id: String(saved) } });
    } catch (reason) {
      setError(reason);
    }
  };

  const count = reading?.songs.length ?? 0;
  const total = reading?.total ?? 0;
  const failure =
    error ?? (reading?.isStuck ? new ProviderError('http', 'spotify', 'No list on the page') : null);
  return (
    <Screen melt={0} over={<TopBar title={title} isSolid />}>
      <View
        style={[styles.content, { paddingTop: insets.top + 64, paddingBottom: Math.max(insets.bottom, 14) }]}
      >
        <View style={styles.window}>
          {failure ? (
            <Failure
              error={failure}
              onRetry={() => {
                setReading(null);
                setError(null);
              }}
            />
          ) : (
            <>
              <SpotifyPage
                list={playlistPage(id)}
                onChange={setReading}
                onEnd={(songs) => void save(songs)}
                onFailure={setError}
              />
              <View style={StyleSheet.absoluteFill}>
                <Gathering
                  songs={reading?.songs ?? []}
                  title={count > 0 ? t('common.tracks', { count }) : t('likes.opening')}
                  note={count > 0 && total > count ? t('likes.of', { count: total }) : t('likes.stay')}
                  part={total > 0 ? Math.min(1, count / total) : 0}
                  isActive={isFocused}
                />
              </View>
            </>
          )}
          <Glass milk={0} rim={0.9} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: GUTTER - 6 },
  window: { flex: 1, borderRadius: radius.card, overflow: 'hidden', justifyContent: 'center' },
});
