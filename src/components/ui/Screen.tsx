import { useIsFocused } from 'expo-router';
import { CurtainView, GlassTargetView } from 'holy-player';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NO_SIDES, SidesContext } from '@/hooks/useSides';
import { device } from '@/lib/device';
import { useLook } from '@/services/player/look';
import { usePlayerView } from '@/store/playerView';
import { color } from '@/theme';

import { Aura } from './Aura';

/** On a television the name of the page stands at its very top. */
const MELT = device.isTv ? 8 : 46;

interface Props {
  children: ReactNode;
  /** Colours of the page itself. Without them it takes those of the song. */
  mesh?: string;
  veil?: number;
  originY?: number;
  /** What scrolls melts away from here up to the clock, in points below it. With 0 nothing melts. */
  melt?: number;
  /** Glass that hangs over the page: the page is seen through it. */
  over?: ReactNode;
  /** Something on the page goes to the very edges of the screen (`useSides`), so the page itself keeps to the safe area. */
  toEdges?: boolean;
}

/** A page: living colour, and what lies on it. The clock stays readable whatever scrolls under it. */
export function Screen({ children, mesh, veil, originY, melt = MELT, over, toEdges = false }: Props) {
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const isCovered = usePlayerView((state) => state.isOpen);
  const ofSong = useLook((state) => state.mesh);
  // The colour goes from edge to edge, and what lies on it leaves room for the glass at the side.
  const sides = { marginLeft: insets.left, marginRight: insets.right };
  const hasSides = insets.left + insets.right > 0;
  return (
    <View style={styles.screen}>
      <GlassTargetView isShut={!isFocused} style={styles.fill}>
        <Aura mesh={mesh ?? ofSong} veil={veil} originY={originY} isActive={isFocused && !isCovered} />
        <SidesContext.Provider value={toEdges ? insets : NO_SIDES}>
          <View style={[styles.fill, !toEdges && sides]}>{children}</View>
        </SidesContext.Provider>
        {melt > 0 && (
          <CurtainView
            pointerEvents="none"
            whole={insets.top * 0.6}
            style={[styles.top, { height: insets.top + melt }]}
          />
        )}
        <View pointerEvents="none" style={[styles.top, styles.shade, { height: insets.top + 18 }]} />
      </GlassTargetView>
      {over && hasSides ? (
        <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, sides]}>
          {over}
        </View>
      ) : (
        over
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.background },
  fill: { flex: 1 },
  top: { position: 'absolute', left: 0, right: 0, top: 0 },
  shade: {
    backgroundImage: 'linear-gradient(180deg, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.26) 55%, rgba(0,0,0,0) 100%)',
  },
});
