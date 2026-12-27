import { FIRST, PartView } from 'holy-player';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';

import { Glass } from '@/components/ui/Glass';
import { PlayDisc } from '@/components/ui/PlayDisc';
import { Text } from '@/components/ui/Text';
import { Touchable } from '@/components/ui/Touchable';
import { useTint } from '@/hooks/useTint';
import { errorKey, useT } from '@/i18n';
import { device } from '@/lib/device';
import { showToast } from '@/lib/toast';
import { color } from '@/theme';

import { MeltedPicture } from './MeltedPicture';

export interface StageItem {
  key: string;
  /** What it is, in a quiet line above the title. */
  kind: string;
  title: string;
  subtitle?: string;
  artworkUrl?: string;
  isPlaying: boolean;
  onOpen: () => void;
  onPlay: () => Promise<unknown>;
}

export const CORNER = 34;
/** The picture is wider than the card and lags behind it. */
const AIR = 28;
const INSET = 20;
const GAP = 12;
const DISC = 58;

const TITLE = 26;
const SMALLEST_TITLE = 17;
/** Of a wide letter of the title, in its font sizes. */
const LETTER = 0.62;

/** It gets smaller if its longest word would be broken in two. */
function titleSize(title: string, room: number): number {
  const longest = Math.max(...title.split(/\s+/).map(({ length }) => length));
  return Math.max(SMALLEST_TITLE, Math.min(TITLE, room / (longest * LETTER)));
}

interface Props {
  item: StageItem;
  /** Its place in the row, and the card the row has been pulled to. */
  index: number;
  at: SharedValue<number>;
  /** So many cards after that one are seen whole too. */
  beside: number;
  width: number;
  height: number;
  /** The arrows of a remote have come to it. */
  onReach?: () => void;
  /** Shown instead of the picture. */
  children?: ReactNode;
}

/** How far the card is from those that are seen whole: less than nothing before them, more after them. */
function farFrom(index: number, at: number, beside: number): number {
  'worklet';
  const way = index - at;
  return way < 0 ? way : Math.max(0, way - beside);
}

/** A large card. Those seen whole stand straight, their neighbours turn away a little. */
export function StageCard({ item, index, at, beside, width, height, onReach, children }: Props) {
  const t = useT();
  const tint = useTint(item.artworkUrl);
  const [isStarting, setStarting] = useState(false);

  const turn = useAnimatedStyle(() => {
    const way = Math.max(-1.6, Math.min(1.6, farFrom(index, at.get(), beside)));
    const far = Math.min(1, Math.abs(way));
    return {
      opacity: 1 - 0.28 * far,
      transform: [
        { perspective: 1100 },
        { translateX: -way * 12 },
        { rotateY: `${-way * 13}deg` },
        { scale: 1 - 0.08 * far },
      ],
    };
  });
  const lag = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: interpolate(farFrom(index, at.get(), beside), [-1, 1], [AIR, -AIR], Extrapolation.CLAMP),
      },
    ],
  }));

  const play = () => {
    setStarting(true);
    item
      .onPlay()
      .catch((error: unknown) => showToast({ key: errorKey(error) }))
      .finally(() => setStarting(false));
  };

  const large = titleSize(item.title, width - INSET * 2 - GAP - DISC);
  return (
    <Animated.View style={[{ width, height }, turn]}>
      <View style={[StyleSheet.absoluteFill, styles.shadow]} />
      {/* A turned card with a melted picture is hard to draw, so it is drawn once. */}
      <PartView isPicture={!children} style={{ width, height }}>
        <Touchable
          nativeID={index === 0 ? FIRST : undefined}
          accessibilityLabel={[item.kind, item.title, item.subtitle].filter(Boolean).join(', ')}
          // From the sofa one chooses the whole card, and it is there to be played.
          onPress={device.isTv ? play : item.onOpen}
          onFocus={onReach}
          style={[styles.card, { width, height }]}
        >
          {children ?? (
            <MeltedPicture
              url={item.artworkUrl}
              height={height}
              surface={tint?.surface ?? color.ink}
              style={[styles.picture, lag]}
            />
          )}
          <View style={styles.words}>
            <View style={styles.names}>
              <Text variant="caption" tone="secondary" numberOfLines={1}>
                {item.kind}
              </Text>
              <Text
                numberOfLines={2}
                style={[styles.title, { fontSize: large, lineHeight: Math.round(large * 1.2) }]}
              >
                {item.title}
              </Text>
              {item.subtitle ? (
                <Text variant="caption" tone="secondary" numberOfLines={2}>
                  {item.subtitle}
                </Text>
              ) : null}
            </View>
            <PlayDisc
              size={DISC}
              label={`${t('collection.play')}: ${item.title}`}
              isPlaying={item.isPlaying}
              isBusy={isStarting}
              focusable={!device.isTv}
              tint={tint?.halo}
              onPress={play}
            />
          </View>
          <Glass radius={CORNER} milk={0} rim={0.9} />
        </Touchable>
      </PartView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: CORNER, overflow: 'hidden', backgroundColor: color.raised },
  shadow: { borderRadius: CORNER, boxShadow: '0 20 40 -8 rgba(0,0,0,0.42)' },
  picture: { left: -AIR, right: -AIR },
  words: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: GAP,
    padding: INSET,
  },
  names: { flex: 1, gap: 3 },
  title: { fontWeight: '700', letterSpacing: -0.7 },
});
