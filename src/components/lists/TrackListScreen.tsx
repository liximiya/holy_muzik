import { useCallback, useState, type ReactElement, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RowPlaceholders } from '@/components/ui/Placeholder';
import { Screen } from '@/components/ui/Screen';
import { TopBar } from '@/components/ui/TopBar';
import { useChoosing } from '@/hooks/useChoosing';
import { useDock } from '@/hooks/useDock';
import { useTint } from '@/hooks/useTint';
import { useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { playTracks, togglePlay } from '@/services/player/controller';
import { useLook } from '@/services/player/look';
import { useIsListPlaying } from '@/store/player';

import { Hero, PhotoHero } from './Hero';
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
  /** The picture is somebody's photo and not a cover. */
  hasPhoto?: boolean;
  /** The app has put this list together. */
  isOffered?: boolean;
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
  hasPhoto = false,
  isOffered = false,
  tracks,
  isLoading,
  empty,
  actions,
  corner,
  footer,
  playlistId,
}: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { contentPadding } = useDock();
  const tint = useTint(artworkUrl);
  const hasTracks = tracks !== undefined && tracks.length > 0;
  const [isScrolled, setScrolled] = useState(false);

  const onPress = useCallback(
    (index: number) => {
      if (tracks) void playTracks(tracks, index, { title, isOffered });
    },
    [tracks, title, isOffered],
  );

  const onChoose = useChoosing(tracks, title, playlistId);

  const isMine = useIsListPlaying(title, tracks);
  const halo = useLook((state) => state.halo);

  const note = [subtitle, hasTracks && t('common.tracks', { count: tracks.length })]
    .filter(Boolean)
    .join(' · ');
  const Head = hasPhoto && artworkUrl ? PhotoHero : Hero;
  const header = hasLight ? (
    <LightHeader
      title={title}
      note={note}
      tint={halo}
      isPlaying={isMine}
      onPress={hasTracks ? () => (isMine ? void togglePlay() : onPress(0)) : undefined}
    />
  ) : (
    <Head title={title} subtitle={note} artworkUrl={artworkUrl}>
      {hasTracks && (
        <PlayRow tracks={tracks} title={title} tint={tint?.halo} isOffered={isOffered}>
          {actions}
        </PlayRow>
      )}
    </Head>
  );

  return (
    <Screen mesh={tint?.mesh} over={<TopBar title={title} isScrolled={isScrolled} corner={corner} />} toEdges>
      <List
        data={tracks}
        keyExtractor={(track, index) => `${track.id}#${index}`}
        ListHeaderComponent={header}
        ListEmptyComponent={isLoading ? <RowPlaceholders /> : empty}
        ListFooterComponent={footer}
        contentContainerStyle={{
          paddingBottom: contentPadding,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        }}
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
