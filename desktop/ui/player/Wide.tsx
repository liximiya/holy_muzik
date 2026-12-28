import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { CloseButton, MenuButton, useOrigin } from '@/components/player/Header';
import { HEADER } from '@/components/player/layout';
import { LyricsView } from '@/components/player/LyricsView';
import { QueueView } from '@/components/player/QueueView';
import { TrackButtons, TrackTitle } from '@/components/player/TrackTitle';
import { useDrag } from '@/components/player/useDrag';
import { Appear } from '@/components/ui/Appear';
import { IconButton } from '@/components/ui/IconButton';
import { Lyrics, Queue } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import { useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { usePlayer } from '@/store/player';
import { useSettings } from '@/store/settings';
import { openness, releasePlayer, setOpen } from '@/store/playerView';
import { color } from '@/theme';

import { FOOTER, type PlayerLayout } from '../playerLayout';
import { Buttons, Loudness } from '../shell/controls';
import { actions } from '../shell/hotkeys';
import { Seek } from '../shell/Seek';

interface Props {
  track: Track;
  isActive: boolean;
  layout: PlayerLayout;
}

/** From this width of the page the volume has its line. */
const FOR_VOLUME = 860;

/** The queue. While the songs after the last one are looked for, that is seen. */
function Coming() {
  const isLast = usePlayer(({ queue, index }) => index === queue.length - 1);
  const isLooking = usePlayer(({ repeat, wantsToPlay }) => repeat === 'off' && wantsToPlay);
  const isWanted = useSettings((state) => state.autoplay);
  return (
    <>
      <QueueView />
      {isLast && isLooking && isWanted && (
        <View pointerEvents="none" style={styles.coming}>
          <Spinner size={30} />
        </View>
      )}
    </>
  );
}

/** The player of a wide window. The cover itself flies above everything, see CoverDeck. */
export function LandscapePlayer({ track, isActive, layout }: Props) {
  const { insets, dock, bottom, wide } = layout;
  const { side, words } = wide;
  const t = useT();
  const origin = useOrigin(track);
  const drag = useDrag({
    value: openness,
    travel: dock.top,
    direction: 'down',
    release: releasePlayer,
    onEnd: setOpen,
  });
  const size = Math.min(40, Math.max(25, words.width / 18));
  return (
    <View style={styles.fill} {...({ dataSet: { main: 'yes' } } as object)}>
      <GestureDetector gesture={drag}>
        <View style={[styles.header, { top: insets.top }]}>
          <CloseButton />
          <Text variant="caption" tone="secondary" align="center" numberOfLines={1} style={styles.fill}>
            {side === 'queue' ? t('player.queue') : origin}
          </Text>
          <MenuButton track={track} />
        </View>
      </GestureDetector>
      {side && (
        <View
          style={[
            styles.words,
            { left: words.left, width: words.width, top: words.top, height: words.height },
          ]}
          {...({ dataSet: { words: side } } as object)}
        >
          <Appear key={side} duration={320} style={styles.fill}>
            {side === 'queue' ? (
              <Coming /> // In a window of another size the lines have other places.
            ) : (
              <LyricsView
                key={`${Math.round(words.width)}×${Math.round(words.height)}`}
                isActive={isActive}
                fontSize={size}
              />
            )}
          </Appear>
        </View>
      )}
      <View style={[styles.footer, { left: wide.left, width: wide.width, bottom, height: FOOTER }]}>
        <Seek isActive={isActive} />
        <View style={styles.row}>
          <View style={styles.side}>
            <View style={styles.names}>
              <TrackTitle track={track} isActive={isActive} hasButtons={false} />
            </View>
            <TrackButtons track={track} />
          </View>
          <Buttons isLarge />
          <View style={[styles.side, styles.end]}>
            <IconButton
              icon={Lyrics}
              label={t(wide.hasWords ? 'player.lyrics' : 'player.noLyrics')}
              iconSize={23}
              disabled={!wide.hasWords}
              accessibilityState={{ selected: side === 'words' }}
              tint={side === 'words' ? color.text : color.tertiary}
              onPress={actions.lyrics}
              style={side === 'words' && styles.chosen}
            />
            <IconButton
              icon={Queue}
              label={t('player.queue')}
              iconSize={23}
              accessibilityState={{ selected: side === 'queue' }}
              tint={side === 'queue' ? color.text : color.tertiary}
              onPress={actions.queue}
              style={side === 'queue' && styles.chosen}
            />
            <Loudness hasLine={wide.width >= FOR_VOLUME} />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: HEADER,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  words: { position: 'absolute' },
  coming: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  footer: { position: 'absolute', justifyContent: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 24 },
  side: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 2 },
  names: { flexShrink: 1, minWidth: 0 },
  end: { justifyContent: 'flex-end', gap: 6 },
  chosen: { borderRadius: 24, backgroundColor: color.control },
});
