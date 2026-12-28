import { FIRST } from 'holy-player';
import { memo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { css, cubicBezier } from 'react-native-reanimated';

import { IconButton } from '@/components/ui/IconButton';
import { Next, Pause, Play, Previous, Repeat, RepeatOne, Shuffle } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/Spinner';
import { Touchable } from '@/components/ui/Touchable';
import { useT } from '@/i18n';
import { next, previous, setRepeat, togglePlay, toggleShuffle } from '@/services/player/controller';
import { usePlayer, type RepeatMode } from '@/store/player';
import { color, size } from '@/theme';

/** One sign turns into the other: they change places in a quarter of a turn. */
export function PlaySign({
  isPlaying,
  iconSize,
  tint = color.text,
}: {
  isPlaying: boolean;
  iconSize: number;
  tint?: string;
}) {
  return (
    <View style={{ width: iconSize, height: iconSize }}>
      <Animated.View style={[StyleSheet.absoluteFill, signs.sign, isPlaying ? signs.gone : signs.here]}>
        <Play size={iconSize} color={tint} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, signs.sign, isPlaying ? signs.here : signs.waiting]}>
        <Pause size={iconSize} color={tint} />
      </Animated.View>
    </View>
  );
}

export function PlayButton({ iconSize, boxSize }: { iconSize: number; boxSize: number }) {
  const t = useT();
  const wantsToPlay = usePlayer((state) => state.wantsToPlay);
  const isWaiting = usePlayer(
    ({ wantsToPlay: wants, isPlaying, status }) =>
      wants && !isPlaying && (status === 'buffering' || status === 'offline'),
  );
  return (
    <Touchable
      nativeID={FIRST}
      accessibilityLabel={t(wantsToPlay ? 'player.pause' : 'player.play')}
      pressedScale={0.88}
      onPress={() => void togglePlay()}
      style={[styles.play, { width: boxSize, height: boxSize }]}
    >
      <PlaySign isPlaying={wantsToPlay} iconSize={iconSize} />
      {isWaiting && <Spinner size={boxSize - 2} tint={color.text} style={StyleSheet.absoluteFill} />}
    </Touchable>
  );
}

const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { off: 'all', all: 'one', one: 'off' };
const REPEAT_LABEL = {
  off: 'player.repeatOff',
  all: 'player.repeatAll',
  one: 'player.repeatOne',
} as const;

/** The five familiar buttons. Nothing around them: the shapes themselves are large enough. */
export const Transport = memo(function Transport({ isCompact = false }: { isCompact?: boolean }) {
  const t = useT();
  const repeat = usePlayer((state) => state.repeat);
  const isShuffled = usePlayer((state) => state.originalQueue !== null);
  const skip = isCompact ? 29 : 34;
  return (
    <View style={[styles.row, isCompact && styles.compact]}>
      <Switch isOn={isShuffled}>
        <IconButton
          icon={Shuffle}
          label={t(isShuffled ? 'player.shuffleOn' : 'player.shuffleOff')}
          iconSize={24}
          accessibilityState={{ selected: isShuffled }}
          tint={isShuffled ? color.text : color.secondary}
          onPress={() => void toggleShuffle()}
        />
      </Switch>
      <IconButton
        icon={Previous}
        label={t('player.previousTrack')}
        iconSize={skip}
        onPress={() => void previous()}
        style={styles.skip}
      />
      <PlayButton iconSize={isCompact ? 46 : 60} boxSize={isCompact ? 60 : 78} />
      <IconButton
        icon={Next}
        label={t('player.nextTrack')}
        iconSize={skip}
        onPress={() => void next()}
        style={styles.skip}
      />
      <Switch isOn={repeat !== 'off'}>
        <IconButton
          icon={repeat === 'one' ? RepeatOne : Repeat}
          label={t(REPEAT_LABEL[repeat])}
          iconSize={24}
          accessibilityState={{ selected: repeat !== 'off' }}
          tint={repeat === 'off' ? color.secondary : color.text}
          onPress={() => void setRepeat(NEXT_REPEAT[repeat])}
        />
      </Switch>
    </View>
  );
});

/** A spark under a button that is switched on: the difference of two whites is hard to see. */
function Switch({ isOn, children }: { isOn: boolean; children: ReactNode }) {
  return (
    <View style={styles.switch}>
      {children}
      <Animated.View pointerEvents="none" style={[styles.spark, signs.spark, isOn ? signs.on : signs.off]} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { height: 88, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  compact: { height: 66 },
  play: { alignItems: 'center', justifyContent: 'center' },
  skip: { width: 58, height: 58 },
  switch: { width: size.touch, alignItems: 'center' },
  spark: {
    position: 'absolute',
    bottom: 4,
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: color.text,
  },
});

const signs = css.create({
  sign: {
    transitionProperty: ['opacity', 'transform'],
    transitionDuration: 240,
    transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
  },
  here: { opacity: 1, transform: [{ scale: 1 }, { rotate: '0deg' }] },
  gone: { opacity: 0, transform: [{ scale: 0.55 }, { rotate: '90deg' }] },
  waiting: { opacity: 0, transform: [{ scale: 0.55 }, { rotate: '-90deg' }] },
  spark: {
    transitionProperty: ['opacity', 'transform'],
    transitionDuration: 260,
    transitionTimingFunction: 'ease-out',
  },
  on: { opacity: 1, transform: [{ scale: 1 }] },
  off: { opacity: 0, transform: [{ scale: 0 }] },
});
