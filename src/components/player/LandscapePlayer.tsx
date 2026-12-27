import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { IconButton } from '@/components/ui/IconButton';
import { Lyrics, Queue, Volume } from '@/components/ui/icons';
import { Slider } from '@/components/ui/Slider';
import { Text } from '@/components/ui/Text';
import { useT } from '@/i18n';
import { device } from '@/lib/device';
import type { Track } from '@/providers/types';
import { useLyrics } from '@/services/lyrics';
import { useVolume } from '@/services/player/volume';
import { openness, releasePlayer, setOpen, usePlayerView } from '@/store/playerView';
import { color, GUTTER } from '@/theme';

import { CloseButton, Header, MenuButton, useOrigin } from './Header';
import { HEADER, type PlayerLayout } from './layout';
import { LyricsView } from './LyricsView';
import { QueueView } from './QueueView';
import { SeekBar } from './SeekBar';
import { TrackButtons, TrackTitle } from './TrackTitle';
import { Transport } from './Transport';
import { useDrag } from './useDrag';

interface Props {
  track: Track;
  isActive: boolean;
  layout: PlayerLayout;
}

/** Two columns: the cover with the buttons on the left, the words or the queue on the right. */
export function LandscapePlayer(props: Props) {
  const { insets, isTall, bottom, dock } = props.layout;
  const drag = useDrag({
    value: openness,
    travel: dock.top,
    direction: 'down',
    release: releasePlayer,
    onEnd: setOpen,
  });
  /** The page is pulled down by its upper edge. */
  const handle = (edge: ReactNode) => (
    <GestureDetector gesture={drag}>
      <View>{edge}</View>
    </GestureDetector>
  );
  const edges = {
    paddingTop: insets.top,
    paddingLeft: insets.left,
    paddingRight: insets.right,
    paddingBottom: bottom,
  };
  return (
    <View style={[styles.fill, edges]}>
      {isTall ? <Tall {...props} handle={handle} /> : <Low {...props} handle={handle} />}
    </View>
  );
}

type Column = Props & { handle: (edge: ReactNode) => ReactNode };

/** Beside the cover are the words, or the queue: when it is asked for, and when there are no words. */
function useSide(track: Track) {
  const page = usePlayerView((state) => state.page);
  const { lyrics, isLoading, error } = useLyrics(track);
  const [isWordless, setWordless] = useState(false);
  // What the last song has shown stays there while the words of this one are looked for.
  const hasNoWords = isLoading ? isWordless : !error && !lyrics?.lines.length && !lyrics?.plain;
  if (hasNoWords !== isWordless) setWordless(hasNoWords);
  return page === 'queue' || (page === 'cover' && hasNoWords) ? 'queue' : 'words';
}

/** A television or a tablet: a large cover with its names under it. */
function Tall({ track, isActive, layout, handle }: Column) {
  const { insets, full, hasVolume, paneWidth } = layout;
  const t = useT();
  const origin = useOrigin(track);
  const isQueue = useSide(track) === 'queue';
  return (
    <View style={styles.panes}>
      <View style={{ width: paneWidth }}>
        {/* The cover itself flies above everything, see CoverDeck. */}
        <View style={{ height: full.y + full.size - insets.top }}>
          {!device.isTv && (
            <View style={styles.corner}>
              <CloseButton />
            </View>
          )}
        </View>
        <View style={styles.controls}>
          <TrackTitle track={track} isActive={isActive} />
          <SeekBar isActive={isActive} />
          <Transport />
          {hasVolume && <VolumeSlider isActive={isActive} />}
        </View>
      </View>
      <View style={styles.fill}>
        {handle(
          <View style={styles.top}>
            <Text
              variant={isQueue ? 'heading' : 'caption'}
              tone={isQueue ? 'text' : 'secondary'}
              numberOfLines={1}
              style={styles.fill}
            >
              {isQueue ? t('player.queue') : origin}
            </Text>
            <PageButton isQueue={isQueue} />
            <MenuButton track={track} />
          </View>,
        )}
        {isQueue ? <QueueView /> : <LyricsView isActive={isActive} fontSize={device.isTv ? 34 : 38} />}
      </View>
    </View>
  );
}

/** A phone on its side: the names stand beside a small cover. */
function Low({ track, isActive, layout, handle }: Column) {
  const { insets, full, paneWidth } = layout;
  const t = useT();
  const isQueue = useSide(track) === 'queue';
  return (
    <>
      {handle(
        <Header track={track}>
          <TrackButtons track={track} />
        </Header>,
      )}
      <View style={styles.panes}>
        <View style={{ width: paneWidth }}>
          <View
            style={[
              styles.beside,
              { height: full.y + full.size - insets.top - HEADER, paddingLeft: full.size + 18 },
            ]}
          >
            <TrackTitle track={track} isActive={isActive} hasButtons={false} />
          </View>
          <View style={styles.controls}>
            <SeekBar isActive={isActive} />
            <Transport isCompact />
          </View>
        </View>
        <View style={styles.fill}>
          <View style={styles.right}>
            <Text variant="heading" style={styles.fill} numberOfLines={1}>
              {t(isQueue ? 'player.queue' : 'player.lyrics')}
            </Text>
            <PageButton isQueue={isQueue} />
          </View>
          {isQueue ? <QueueView /> : <LyricsView isActive={isActive} fontSize={25} />}
        </View>
      </View>
    </>
  );
}

function PageButton({ isQueue }: { isQueue: boolean }) {
  const t = useT();
  return (
    <IconButton
      icon={isQueue ? Lyrics : Queue}
      label={t(isQueue ? 'player.lyrics' : 'player.queue')}
      iconSize={25}
      onPress={() => usePlayerView.setState({ page: isQueue ? 'lyrics' : 'queue' })}
    />
  );
}

function VolumeSlider({ isActive }: { isActive: boolean }) {
  const t = useT();
  const [volume, setVolume] = useVolume(isActive);
  return (
    <View style={styles.volume}>
      <Volume size={20} color={color.secondary} />
      <View style={styles.fill}>
        <Slider value={volume} label={t('player.volume')} onPreview={setVolume} onChange={setVolume} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  panes: { flex: 1, flexDirection: 'row', gap: GUTTER * 1.8, paddingHorizontal: GUTTER },
  corner: { position: 'absolute', left: -4, top: 6 },
  beside: { justifyContent: 'center' },
  controls: { flex: 1, justifyContent: 'space-evenly' },
  top: { height: HEADER, flexDirection: 'row', alignItems: 'center', gap: 6 },
  right: { height: 48, flexDirection: 'row', alignItems: 'center' },
  volume: { flexDirection: 'row', alignItems: 'center', gap: 14 },
});
