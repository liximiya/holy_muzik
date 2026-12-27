import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Cover } from '@/components/ui/Cover';
import { Glass } from '@/components/ui/Glass';
import { Clock, Downloaded, Heart, Link, type Icon } from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import { Touchable } from '@/components/ui/Touchable';
import { useRoom } from '@/hooks/useDock';
import { useT } from '@/i18n';
import { canImport } from '@/lib/device';
import { playlistsQuery } from '@/services/home';
import { GUTTER } from '@/theme';

const HEIGHT = 62;
const INSET = 7;
const COVER = HEIGHT - INSET * 2;
const CORNER = 20;
const PLAYLISTS = 4;

interface Tile {
  key: string;
  title: string;
  icon?: Icon;
  light?: string;
  artworkUrl?: string | null;
  onPress: () => void;
}

/** The shortest way to what is opened every day. */
export function Tiles() {
  const t = useT();
  const router = useRouter();
  const { width } = useRoom();
  const { data: playlists = [] } = useQuery(playlistsQuery);

  const tiles: Tile[] = [
    {
      key: 'liked',
      title: t('library.liked'),
      icon: Heart,
      light: '#FF4F78',
      onPress: () => router.navigate({ pathname: '/library', params: { part: 'songs' } }),
    },
    {
      key: 'downloads',
      title: t('library.downloads'),
      icon: Downloaded,
      light: '#3FC8FF',
      onPress: () => router.navigate({ pathname: '/library', params: { part: 'downloads' } }),
    },
    ...playlists.slice(0, PLAYLISTS).map(({ id, title, artworkUrl }) => ({
      key: `playlist${id}`,
      title,
      artworkUrl,
      onPress: () => router.push({ pathname: '/playlist/[id]', params: { id: String(id) } }),
    })),
  ];
  // While there are few playlists, the empty places are for how to get them.
  if (playlists.length < 2) {
    tiles.push({
      key: 'history',
      title: t('library.history'),
      icon: Clock,
      light: '#FFB13F',
      onPress: () => router.push('/history'),
    });
  }
  if (playlists.length === 0 && canImport) {
    tiles.push({
      key: 'import',
      title: t('home.import'),
      icon: Link,
      light: '#7BE07B',
      onPress: () => router.push('/import'),
    });
  }

  // The rows come out equal.
  const columns = width < 600 ? 2 : tiles.length > 4 ? 3 : width < 900 ? 2 : 4;
  const side = (width - (GUTTER - 6) * 2 - GAP * (columns - 1)) / columns;
  return (
    <View style={styles.tiles}>
      {tiles.map(({ key, title, icon: Sign, light, artworkUrl, onPress }) => (
        <Touchable
          key={key}
          accessibilityLabel={title}
          onPress={onPress}
          style={[styles.tile, { width: side }]}
        >
          <Glass radius={CORNER} milk={0.15} />
          {Sign ? (
            <View style={styles.sign}>
              <Glass radius={CORNER - INSET} tint={light} depth={0.72} milk={0.2} />
              <Sign size={23} isFilled strokeWidth={2} />
            </View>
          ) : (
            <Cover url={artworkUrl} size={COVER} radius={CORNER - INSET} />
          )}
          <Text variant="label" numberOfLines={2} style={styles.title}>
            {title}
          </Text>
        </Touchable>
      ))}
    </View>
  );
}

const GAP = 10;

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingHorizontal: GUTTER - 6 },
  tile: {
    height: HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: INSET,
    paddingRight: 12,
  },
  sign: { width: COVER, height: COVER, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, lineHeight: 18 },
});
