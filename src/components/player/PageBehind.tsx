import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { IconButton } from '@/components/ui/IconButton';
import { ChevronDown, Lyrics, Queue } from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import { artistName, useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { depth, releasePage, setDeep, setPlayerPage } from '@/store/playerView';
import { GUTTER, size } from '@/theme';

import { Arriving } from './Arriving';
import { PANEL, type PlayerLayout } from './layout';
import { PANEL_TEXT_SIZE, PANEL_TEXT_X } from './LyricPanel';
import { LyricsView } from './LyricsView';
import { QueueView } from './QueueView';
import { SeekBar } from './SeekBar';
import { Transport } from './Transport';
import { useDrag } from './useDrag';

interface Props {
  track: Track;
  page: 'lyrics' | 'queue';
  /** The page is open, not only on its way. */
  isActive: boolean;
  layout: PlayerLayout;
}

/** What is behind the cover: the words or the queue, on the whole screen. */
export function PageBehind({ track, page, isActive, layout }: Props) {
  const t = useT();
  const { thumb, words, bottom, height } = layout;
  const drag = useDrag({
    value: depth,
    travel: height * 0.6,
    direction: 'down',
    release: releasePage,
    onEnd: setDeep,
  });
  return (
    <View
      pointerEvents={isActive ? 'auto' : 'none'}
      importantForAccessibility={isActive ? 'auto' : 'no-hide-descendants'}
      style={StyleSheet.absoluteFill}
    >
      <View style={[styles.content, words]}>
        {page === 'queue' ? (
          <Arriving by={depth} at={0.3} from={height * 0.3} style={styles.fill}>
            <QueueView />
          </Arriving>
        ) : (
          <LyricsView
            isActive
            flight={{
              by: depth,
              // Where the line is now, seen from the page of the words.
              x: PANEL_TEXT_X - GUTTER,
              y: height - bottom - PANEL / 2 - words.top,
              scale: PANEL_TEXT_SIZE,
              top: words.top,
            }}
          />
        )}
      </View>
      <Arriving by={depth} at={0.5} from={-20} style={[styles.top, { top: thumb.y - 3 }]}>
        <GestureDetector gesture={drag}>
          <View style={[styles.row, { paddingLeft: thumb.x + thumb.size + 14 }]}>
            <View style={styles.names}>
              <Text variant="label" numberOfLines={1}>
                {track.title}
              </Text>
              <Text variant="caption" tone="secondary" numberOfLines={1}>
                {artistName(track, t)}
              </Text>
            </View>
            <IconButton
              icon={page === 'queue' ? Lyrics : Queue}
              label={t(page === 'queue' ? 'player.lyrics' : 'player.queue')}
              isRaised
              onPress={() => setPlayerPage(page === 'queue' ? 'lyrics' : 'queue')}
            />
            <IconButton
              icon={ChevronDown}
              label={t('common.back')}
              isRaised
              onPress={() => setPlayerPage('cover')}
            />
          </View>
        </GestureDetector>
      </Arriving>
      <Arriving by={depth} at={0.5} from={70} style={[styles.controls, { bottom }]}>
        <SeekBar isActive={isActive} />
        <Transport isCompact />
      </Arriving>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { position: 'absolute', left: 0, right: 0 },
  row: { height: size.miniCover + 6, flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 14 },
  names: { flex: 1, gap: 1 },
  content: { position: 'absolute', left: GUTTER, right: GUTTER },
  controls: { position: 'absolute', left: GUTTER + 2, right: GUTTER + 2 },
});
