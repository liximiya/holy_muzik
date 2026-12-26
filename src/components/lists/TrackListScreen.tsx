import { useRouter } from 'expo-router';
import { useCallback, useState, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { css } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/ui/Glass';
import { IconButton, RAISED } from '@/components/ui/IconButton';
import { ChevronLeft } from '@/components/ui/icons';
import { RowPlaceholders } from '@/components/ui/Placeholder';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { useChoosing } from '@/hooks/useChoosing';
import { useDock } from '@/hooks/useDock';
import { useTint } from '@/hooks/useTint';
import { useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { playTracks, togglePlay } from '@/services/player/controller';
import { useLook } from '@/services/player/look';
import { useIsListPlaying } from '@/store/player';

import { Hero } from './Hero';
import { LightHeader } from './LightHeader';
import { List } from './List';
import { PlayRow } from './PlayRow';
import { TrackRow } from './TrackRow';

interface Props {
  title: string;
  subtitle?: string;
  artworkUrl?: string | null;
  /** A list of the app itself, like the history: only its name stands at its top. */
  hasLight?: boolean;
  tracks: readonly Track[] | undefined;
  isLoading: boolean;
  /** Shown when there is nothing to list. */
  empty: ReactElement;
  /** More buttons after "Play" and "Shuffle". */
  actions?: ReactNode;
  /** A button in the top right corner. */
  corner?: ReactNode;
  footer?: ReactElement;
  playlistId?: number;
}

/** After this many points of scrolling the name moves into the bar at the top. */
const NAME_GONE = 260;

/** Every list of songs — a playlist, an album, likes, downloads — is this screen. */
export function TrackListScreen({
  title,
  subtitle,
  artworkUrl,
  hasLight = false,
  tracks,
  isLoading,
  empty,
  actions,
  corner,
  footer,
  playlistId,
}: Props) {
  const t = useT();
  const { contentPadding } = useDock();
  const tint = useTint(artworkUrl);
  const hasTracks = tracks !== undefined && tracks.length > 0;
  const [isScrolled, setScrolled] = useState(false);

  const onPress = useCallback(
    (index: number) => {
      if (tracks) void playTracks(tracks, index, { title });
    },
    [tracks, title],
  );

  const onChoose = useChoosing(tracks, title, playlistId);

  const isMine = useIsListPlaying(title, tracks);
  const halo = useLook((state) => state.halo);

  const note = [subtitle, hasTracks && t('common.tracks', { count: tracks.length })]
    .filter(Boolean)
    .join(' · ');
  const header = hasLight ? (
    <LightHeader
      title={title}
      note={note}
      tint={halo}
      isPlaying={isMine}
      onPress={() => (isMine ? void togglePlay() : onPress(0))}
    />
  ) : (
    <Hero title={title} subtitle={note} artworkUrl={artworkUrl}>
      {hasTracks && (
        <PlayRow tracks={tracks} title={title} tint={tint?.halo}>
          {actions}
        </PlayRow>
      )}
    </Hero>
  );

  return (
    <Screen mesh={tint?.mesh} over={<TopBar title={title} isSolid={isScrolled} corner={corner} />}>
      <List
        data={tracks}
        keyExtractor={(track, index) => `${track.id}#${index}`}
        ListHeaderComponent={hasLight && !hasTracks ? undefined : header}
        ListEmptyComponent={isLoading ? <RowPlaceholders /> : empty}
        ListFooterComponent={footer}
        contentContainerStyle={{ paddingBottom: contentPadding }}
        drawDistance={260}
        onScroll={({ nativeEvent }) => setScrolled(nativeEvent.contentOffset.y > NAME_GONE)}
        renderItem={({ item, index }) => (
          <TrackRow
            track={item}
            index={index}
            onPress={onPress}
            onChoose={onChoose}
            playlistId={playlistId}
          />
        )}
      />
    </Screen>
  );
}

/**
 * The way back, a round piece of glass over the page. When the name of the page has scrolled away,
 * it appears here in a piece of its own.
 */
export function TopBar({ title, isSolid, corner }: { title: string; isSolid: boolean; corner?: ReactNode }) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const surface = useLook((state) => state.surface);
  return (
    <View style={[styles.bar, { paddingTop: insets.top + 6 }]} pointerEvents="box-none">
      <IconButton icon={ChevronLeft} label={t('common.back')} isRaised isOver onPress={() => router.back()} />
      <View style={styles.middle} pointerEvents="none">
        <Animated.View
          importantForAccessibility="no-hide-descendants"
          style={[styles.name, fades.fade, isSolid ? fades.shown : fades.hidden]}
        >
          <Glass radius={RAISED / 2} isOver tint={surface} depth={0.4} milk={0.12} />
          <Text variant="label" numberOfLines={1}>
            {title}
          </Text>
        </Animated.View>
      </View>
      {corner || <View style={styles.corner} />}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  middle: { flex: 1, alignItems: 'center', paddingHorizontal: 10 },
  name: { height: RAISED, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 20 },
  corner: { width: RAISED },
});

const fades = css.create({
  fade: {
    transitionProperty: ['opacity', 'transform'],
    transitionDuration: 260,
    transitionTimingFunction: 'ease-out',
  },
  shown: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
  hidden: { opacity: 0, transform: [{ translateY: 14 }, { scale: 0.92 }] },
});
