import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { PlaySign } from '@/components/player/Transport';
import { IconButton } from '@/components/ui/IconButton';
import { Next, Previous, Repeat, RepeatOne, Shuffle, Volume } from '@/components/ui/icons';
import { Slider } from '@/components/ui/Slider';
import { Spinner } from '@/components/ui/Spinner';
import { Touchable } from '@/components/ui/Touchable';
import { useT } from '@/i18n';
import { togglePlay } from '@/services/player/controller';
import { useLook } from '@/services/player/look';
import { useVolume } from '@/services/player/volume';
import { usePlayer } from '@/store/player';
import { color } from '@/theme';

import { Quiet, Silent } from '../icons';
import { actions, addVolume } from './hotkeys';

const REPEAT_LABEL = {
  off: 'player.repeatOff',
  all: 'player.repeatAll',
  one: 'player.repeatOne',
} as const;

function PlayDisc({ size }: { size: number }) {
  const t = useT();
  const wantsToPlay = usePlayer((state) => state.wantsToPlay);
  const isWaiting = usePlayer(
    ({ wantsToPlay: wants, isPlaying, status }) =>
      wants && !isPlaying && (status === 'buffering' || status === 'offline'),
  );
  return (
    <Touchable
      accessibilityLabel={t(wantsToPlay ? 'player.pause' : 'player.play')}
      pressedScale={0.92}
      onPress={() => void togglePlay()}
      style={[styles.disc, { width: size, height: size, borderRadius: size / 2 }]}
    >
      <PlaySign isPlaying={wantsToPlay} iconSize={Math.round(size * 0.54)} tint={color.ink} />
      {isWaiting && <Spinner size={size - 4} tint={color.ink} style={styles.wait} />}
    </Touchable>
  );
}

/** The five buttons of the music. The white one is the only bright thing among them. */
export const Buttons = memo(function Buttons({ isLarge = false }: { isLarge?: boolean }) {
  const t = useT();
  const repeat = usePlayer((state) => state.repeat);
  const isShuffled = usePlayer((state) => state.originalQueue !== null);
  const [small, skip, box] = isLarge ? [21, 28, 48] : [18, 22, 38];
  const button = { width: box, height: box };
  return (
    <View style={[styles.buttons, { gap: isLarge ? 12 : 6 }]}>
      <View>
        <IconButton
          icon={Shuffle}
          label={t(isShuffled ? 'player.shuffleOn' : 'player.shuffleOff')}
          iconSize={small}
          accessibilityState={{ selected: isShuffled }}
          tint={isShuffled ? color.text : color.secondary}
          onPress={actions.shuffle}
          style={[button, isShuffled && styles.on]}
        />
        {isShuffled && <View pointerEvents="none" style={styles.spark} />}
      </View>
      <IconButton
        icon={Previous}
        label={t('player.previousTrack')}
        iconSize={skip}
        onPress={actions.previous}
        style={button}
      />
      <PlayDisc size={isLarge ? 60 : 38} />
      <IconButton
        icon={Next}
        label={t('player.nextTrack')}
        iconSize={skip}
        onPress={actions.next}
        style={button}
      />
      <View>
        <IconButton
          icon={repeat === 'one' ? RepeatOne : Repeat}
          label={t(REPEAT_LABEL[repeat])}
          iconSize={small}
          accessibilityState={{ selected: repeat !== 'off' }}
          tint={repeat === 'off' ? color.secondary : color.text}
          onPress={actions.repeat}
          style={[button, repeat !== 'off' && styles.on]}
        />
        {repeat !== 'off' && <View pointerEvents="none" style={styles.spark} />}
      </View>
    </View>
  );
});

/** The line is thin and quiet until the mouse comes to it. The wheel turns the volume over any part of it. */
export function Loudness({ hasLine = true }: { hasLine?: boolean }) {
  const t = useT();
  const halo = useLook((state) => state.halo);
  const [volume, setVolume] = useVolume(true);
  return (
    <View
      style={styles.volume}
      {...({
        dataSet: { quiet: 'yes' },
        onWheel: ({ deltaY }: WheelEvent) => void addVolume(deltaY < 0 ? 0.05 : -0.05),
      } as object)}
    >
      <IconButton
        icon={volume === 0 ? Silent : volume < 0.5 ? Quiet : Volume}
        label={t('player.volume')}
        iconSize={21}
        tint={color.secondary}
        onPress={actions.mute}
        style={styles.button}
      />
      {hasLine && (
        <View style={styles.line}>
          <Slider
            value={volume}
            label={t('player.volume')}
            glow={halo}
            onPreview={setVolume}
            onChange={setVolume}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  disc: { alignItems: 'center', justifyContent: 'center', backgroundColor: color.text },
  wait: { position: 'absolute', left: 2, top: 2 },
  buttons: { flexDirection: 'row', alignItems: 'center' },
  /** A switch that is on: a light disc under it and a spark. */
  on: { borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.2)' },
  spark: {
    position: 'absolute',
    bottom: 3,
    alignSelf: 'center',
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: color.text,
  },
  volume: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  button: { width: 40, height: 40 },
  line: { width: 96 },
});
