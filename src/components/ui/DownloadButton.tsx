import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { color, motion } from '@/theme';

import { IconButton } from './IconButton';
import { Close, Download, Downloaded } from './icons';

const Arc = Animated.createAnimatedComponent(Circle);
const RADIUS = 13;
const LENGTH = 2 * Math.PI * RADIUS;

export type DownloadStage = 'none' | 'coming' | 'done';

interface Props {
  stage: DownloadStage;
  /** How much has come, from 0 to 1. */
  part: number;
  label: string;
  tint?: string;
  iconSize?: number;
  isRaised?: boolean;
  onPress: () => void;
}

/** Saves music on the phone. While it is coming, a ring closes around the button. */
export function DownloadButton({
  stage,
  part,
  label,
  tint = color.secondary,
  iconSize = 25,
  isRaised = false,
  onPress,
}: Props) {
  const isComing = stage === 'coming';
  return (
    <View>
      {isComing && <Progress part={part} />}
      <Animated.View key={stage} entering={FadeIn}>
        <IconButton
          icon={stage === 'done' ? Downloaded : isComing ? Close : Download}
          label={label}
          iconSize={isComing ? 13 : iconSize}
          tint={stage === 'done' ? color.text : tint}
          isRaised={isRaised}
          onPress={onPress}
        />
      </Animated.View>
    </View>
  );
}

function Progress({ part }: { part: number }) {
  const shown = useSharedValue(part);
  useEffect(() => {
    shown.set(withTiming(part, { duration: 500, easing: motion.easeOut }));
  }, [part, shown]);
  const arc = useAnimatedProps(() => ({ strokeDashoffset: LENGTH * (1 - Math.max(0.03, shown.get())) }));
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.progress]}>
      <Svg width={30} height={30} viewBox="0 0 30 30">
        <Circle cx={15} cy={15} r={RADIUS} stroke={color.faint} strokeWidth={2} fill="none" />
        <Arc
          cx={15}
          cy={15}
          r={RADIUS}
          stroke={color.text}
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray={LENGTH}
          animatedProps={arc}
          rotation={-90}
          origin="15, 15"
          fill="none"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({ progress: { alignItems: 'center', justifyContent: 'center' } });
