import { Image } from 'expo-image';
import { FIRST, MeltView, PartView } from 'holy-player';
import { useState, type ReactNode } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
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
import { artworkAt } from '@/lib/artwork';
import { withOpacity } from '@/lib/color';
import { device } from '@/lib/device';
import { showToast } from '@/lib/toast';
import { color } from '@/theme';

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
const DENSITY = Math.min(PixelRatio.get(), 2);

interface Props {
  item: StageItem;
  /** How far it is from the middle of the stage, in cards. */
  index: number;
  at: SharedValue<number>;
  width: number;
  height: number;
  /** Shown instead of the picture. */
  children?: ReactNode;
}

/** A large card. The one in the middle stands straight, its neighbours turn away a little. */
export function StageCard({ item, index, at, width, height, children }: Props) {
  const t = useT();
  const tint = useTint(item.artworkUrl);
  const [isStarting, setStarting] = useState(false);
  const surface = tint?.surface ?? color.ink;

  const turn = useAnimatedStyle(() => {
    const way = Math.max(-1.6, Math.min(1.6, index - at.get()));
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
    transform: [{ translateX: interpolate(index - at.get(), [-1, 1], [AIR, -AIR], Extrapolation.CLAMP) }],
  }));

  const play = () => {
    setStarting(true);
    item
      .onPlay()
      .catch((error: unknown) => showToast({ key: errorKey(error) }))
      .finally(() => setStarting(false));
  };

  const picture = (blurRadius: number, size: number) => (
    <Animated.View style={[styles.picture, { height }, lag]}>
      <Image
        source={artworkAt(item.artworkUrl, size * DENSITY)}
        blurRadius={blurRadius}
        contentFit="cover"
        transition={260}
        accessible={false}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );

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
          style={[styles.card, { width, height }]}
        >
          {children ?? (
            <>
              {picture(0, height)}
              {/* Towards the words the picture itself melts and becomes the glass they are written on. */}
              <MeltView
                fromTop={height * 0.24}
                fromBottom={0}
                style={[styles.melted, { height: height * 0.56 }]}
              >
                {picture(25, 200)}
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    {
                      backgroundImage: `linear-gradient(180deg, ${withOpacity(surface, 0)} 0%, ${withOpacity(surface, 0.55)} 48%, ${withOpacity(surface, 0.8)} 100%)`,
                    },
                  ]}
                />
              </MeltView>
            </>
          )}
          <View style={styles.words}>
            <View style={styles.names}>
              <Text variant="caption" tone="secondary" numberOfLines={1}>
                {item.kind}
              </Text>
              <Text numberOfLines={2} style={styles.title}>
                {item.title}
              </Text>
              {item.subtitle ? (
                <Text variant="caption" tone="secondary" numberOfLines={2}>
                  {item.subtitle}
                </Text>
              ) : null}
            </View>
            <PlayDisc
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
  picture: { position: 'absolute', left: -AIR, right: -AIR, bottom: 0 },
  melted: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  words: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
    padding: 20,
  },
  names: { flex: 1, gap: 3 },
  title: { fontSize: 26, lineHeight: 31, fontWeight: '700', letterSpacing: -0.7 },
});
