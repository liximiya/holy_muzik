import { useMemo, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { css } from 'react-native-reanimated';

import { Aura } from '@/components/ui/Aura';
import { Halo } from '@/components/ui/Halo';
import { Text } from '@/components/ui/Text';
import { artworkAt } from '@/lib/artwork';
import type { Track } from '@/providers/types';
import { useLook } from '@/services/player/look';
import { color } from '@/theme';

const DISCS = 7;

interface Props {
  songs: readonly Track[];
  title: string;
  note?: string;
  /** How much is done, from 0 to 1. */
  part?: number;
  isActive: boolean;
  children?: ReactNode;
}

/** Songs on their way from another player: the covers of the first ones circle around the light. */
export function Gathering({ songs, title, note, part, isActive, children }: Props) {
  const look = useLook();
  const { width, height } = useWindowDimensions();
  const ring = Math.min(width * 0.56, height * 0.27, 260);
  // The first page brings enough of them, and then they stay the same.
  const first = songs.slice(0, DISCS * 4);
  const urls = first.flatMap(({ artworkUrl }) => artworkAt(artworkUrl, 160) ?? []);
  const wanted = [...new Set(urls)].slice(0, DISCS).join(' ');
  const covers = useMemo(() => wanted.split(' ').filter(Boolean), [wanted]);
  return (
    <View style={styles.card}>
      <Aura mesh={look.mesh} veil={0.42} isActive={isActive} originY={0.34} />
      <View style={styles.middle}>
        <Halo
          width={ring}
          height={ring * 0.36}
          thickness={ring * 0.02}
          reach={ring * 0.2}
          tint={look.halo}
          covers={covers}
          discRadius={ring * 0.17}
          isActive={isActive}
        />
        <View style={[styles.words, { marginTop: ring * 0.42 }]} accessibilityLiveRegion="polite">
          <Text align="center" numberOfLines={2} adjustsFontSizeToFit style={styles.title}>
            {title}
          </Text>
          {note && (
            <Text tone="secondary" align="center">
              {note}
            </Text>
          )}
        </View>
        {part !== undefined && (
          <View style={styles.rail}>
            <Animated.View style={[styles.fill, grows.fill, { transform: [{ scaleX: part }] }]} />
          </View>
        )}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, padding: 18, gap: 12 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  words: { gap: 6, paddingHorizontal: 12 },
  title: {
    fontSize: 34,
    lineHeight: 41,
    fontWeight: '700',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  rail: {
    width: 190,
    height: 4,
    marginTop: 20,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: color.faint,
  },
  fill: { flex: 1, backgroundColor: color.text, transformOrigin: 'left' },
});

const grows = css.create({
  fill: {
    transitionProperty: 'transform',
    transitionDuration: 700,
    transitionTimingFunction: 'ease-out',
  },
});
