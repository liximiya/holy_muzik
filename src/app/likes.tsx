import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Gathering } from '@/components/import/Gathering';
import { ProfileForm } from '@/components/import/ProfileForm';
import { SpotifyPage } from '@/components/import/SpotifyPage';
import { Appear } from '@/components/ui/Appear';
import { Button } from '@/components/ui/Button';
import { Failure } from '@/components/ui/Failure';
import { Glass } from '@/components/ui/Glass';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { TopBar } from '@/components/ui/TopBar';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { errorKey, useT } from '@/i18n';
import { sourceName } from '@/i18n/sourceName';
import { isAbortError } from '@/lib/http';
import { showToast } from '@/lib/toast';
import type { Track } from '@/providers/types';
import { addFavourites, favouritesOf, type Added, type OpenProfile } from '@/services/import/favourites';
import { LIKED_PAGE, SIGN_IN_PAGE, type Reading, type Songs } from '@/services/import/spotifyPage';
import { GUTTER, radius } from '@/theme';

type Player = 'spotify' | OpenProfile;

interface Found {
  songs: readonly Track[];
  total: number;
}

/** Everything the user likes in another player comes over here: they only say who they are. */
export default function LikesScreen() {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const isFocused = useIsFocused();
  const { from = 'spotify' } = useLocalSearchParams<{ from?: Player }>();
  const [found, setFound] = useState<Found | null>(null);
  const [isStuck, setStuck] = useState(false);
  const [result, setResult] = useState<(Added & { songs: Songs }) | null>(null);
  /** Only of Spotify: its page cannot be opened. */
  const [error, setError] = useState<unknown>(null);
  const work = useRef<AbortController>(undefined);
  useEffect(() => () => work.current?.abort(), []);

  const fail = (reason: unknown) => {
    if (isAbortError(reason)) return;
    setFound(null);
    if (from === 'spotify') setError(reason);
    else showToast({ key: errorKey(reason) });
  };
  const finish = async (songs: Songs) => {
    if (songs.tracks.length === 0) {
      setFound(null);
      return showToast({ key: 'likes.none' });
    }
    try {
      setResult({ ...(await addFavourites(songs.tracks)), songs });
    } catch (reason) {
      fail(reason);
    }
  };
  const read = (reading: Reading) => {
    setStuck(reading.isStuck);
    setFound((before) => {
      if (reading.at !== 'player') return null;
      if (before?.songs === reading.songs && before.total === reading.total) return before;
      return { songs: reading.songs, total: reading.total };
    });
  };
  const start = (profile: string) => {
    if (from === 'spotify') return;
    const controller = new AbortController();
    work.current = controller;
    setFound({ songs: [], total: 0 });
    let promised = 0;
    favouritesOf(from, profile, {
      signal: controller.signal,
      onFound: (songs, total) => {
        promised = total;
        setFound({ songs: songs.slice(), total });
      },
    })
      .then((tracks) => finish({ tracks, total: promised, isWhole: true }))
      .catch(fail);
  };

  const summary = ({ known, songs }: Added & { songs: Songs }) => {
    const missing = songs.total - songs.tracks.length;
    return [
      known > 0 && t('likes.known', { count: known }),
      // Services go on counting songs that nobody can open any more.
      songs.isWhole && missing > 0 && t('likes.gone', { count: missing }),
      !songs.isWhole && t('likes.partly', { found: songs.tracks.length, total: songs.total }),
    ]
      .filter(Boolean)
      .join(' ');
  };

  const count = found?.songs.length ?? 0;
  const total = found?.total ?? 0;
  const progress = (
    <Gathering
      songs={found?.songs ?? []}
      title={count > 0 ? t('common.tracks', { count }) : t('likes.opening')}
      note={count > 0 && total > count ? t('likes.of', { count: total }) : t('likes.stay')}
      part={total > 0 ? Math.min(1, count / total) : 0}
      isActive={isFocused}
    />
  );
  const top = insets.top + 64;
  const bottom = Math.max(insets.bottom, 14) + keyboard;

  const isForm = from !== 'spotify' && !found && !result;
  const isPage = from === 'spotify' && !result && error === null;
  return (
    <Screen melt={0} over={<TopBar title={sourceName(from, t)} />}>
      {from !== 'spotify' && (
        // It stays there unseen: after a failure nobody wants to type the name again.
        <View style={isForm ? styles.fill : styles.unseen}>
          <ProfileForm source={from} paddingTop={top} paddingBottom={bottom} onStart={start} />
        </View>
      )}
      {!isForm && (
        <View style={[styles.content, { paddingTop: top, paddingBottom: bottom }]}>
          {isPage && (!found || isStuck) && (
            <Text variant="caption" tone="secondary" style={styles.hint}>
              {t(isStuck ? 'likes.asks' : 'likes.signIn')}
            </Text>
          )}
          <View style={styles.window}>
            {isPage && (
              <SpotifyPage
                signIn={SIGN_IN_PAGE}
                list={LIKED_PAGE}
                onChange={read}
                onEnd={(songs) => void finish(songs)}
                onFailure={fail}
              />
            )}
            {error !== null && (
              <View style={styles.failure}>
                <Failure error={error} onRetry={() => setError(null)} />
              </View>
            )}
            {found && !isStuck && !result && error === null && (
              <Appear style={isPage ? StyleSheet.absoluteFill : styles.fill}>{progress}</Appear>
            )}
            {result && (
              <Gathering
                songs={result.songs.tracks}
                title={result.added > 0 ? t('likes.added', { count: result.added }) : t('likes.nothingNew')}
                note={summary(result)}
                isActive={isFocused}
              >
                <Button
                  kind="primary"
                  title={t('likes.open')}
                  onPress={() => router.dismissTo({ pathname: '/library', params: { part: 'songs' } })}
                />
                <Button title={t('likes.more')} onPress={() => router.back()} />
              </Gathering>
            )}
            <Glass milk={0} rim={0.9} />
          </View>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  unseen: { display: 'none' },
  content: { flex: 1, paddingHorizontal: GUTTER - 6, gap: 12 },
  hint: { paddingHorizontal: 8 },
  failure: { flex: 1, justifyContent: 'center' },
  window: { flex: 1, borderRadius: radius.card, overflow: 'hidden', backgroundColor: '#121212' },
});
