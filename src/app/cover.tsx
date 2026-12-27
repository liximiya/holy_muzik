import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import HolyPlayer from 'holy-player';
import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { clamp, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useClosePage } from '@/hooks/useClosePage';
import { errorKey, useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import { setCover } from '@/services/playlists';
import { color, GUTTER, motion, radius } from '@/theme';

/** The picture can be made larger than the window so many times. */
const LARGEST = 4;
const DOUBLE_TAP = 2;
/** The frame around the window is wide enough to darken any screen. */
const FRAME = 2000;

type Params = {
  /** What the cover is for: a playlist or a song of the phone. */
  playlistId?: string;
  trackId?: string;
  uri: string;
  width: string;
  height: string;
};

/** The user cuts a square out of their picture: a cover. */
export default function CoverScreen() {
  const t = useT();
  const router = useRouter();
  const close = useClosePage();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const params = useLocalSearchParams<Params>();
  const [isBusy, setBusy] = useState(false);
  const wide = Number(params.width);
  const tall = Number(params.height);

  const isLying = window.width > window.height;
  const side = isLying
    ? Math.min(window.height - insets.top - insets.bottom - 40, window.width * 0.5)
    : Math.min(window.width - 2 * GUTTER, window.height - insets.top - insets.bottom - 260);
  const middleX = isLying ? insets.left + GUTTER + side / 2 : window.width / 2;
  const middleY = isLying ? window.height / 2 : insets.top + 110 + side / 2;

  /** At first the picture just covers the window. */
  const fit = side / Math.min(wide, tall);
  const width = wide * fit;
  const height = tall * fit;

  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const scale = useSharedValue(1);

  const settle = () => {
    'worklet';
    const size = clamp(scale.get(), 1, LARGEST);
    const roomX = (width * size - side) / 2;
    const roomY = (height * size - side) / 2;
    const part = size / scale.get();
    scale.set(withSpring(size, motion.settle));
    x.set(withSpring(clamp(x.get() * part, -roomX, roomX), motion.settle));
    y.set(withSpring(clamp(y.get() * part, -roomY, roomY), motion.settle));
  };

  const pan = usePanGesture({
    minDistance: 1,
    onUpdate: (event) => {
      'worklet';
      // Beyond its edge the picture follows the finger reluctantly.
      const roomX = (width * scale.get() - side) / 2;
      const roomY = (height * scale.get() - side) / 2;
      x.set(x.get() + event.changeX * (Math.abs(x.get()) > roomX ? 0.4 : 1));
      y.set(y.get() + event.changeY * (Math.abs(y.get()) > roomY ? 0.4 : 1));
    },
    onFinalize: () => {
      'worklet';
      settle();
    },
  });
  const pinch = usePinchGesture({
    onUpdate: (event) => {
      'worklet';
      const next = clamp(scale.get() * event.scaleChange, 0.7, LARGEST * 1.3);
      const part = next / scale.get();
      // What is between the fingers stays between them.
      const focusX = event.focalX - middleX;
      const focusY = event.focalY - middleY;
      x.set(focusX - (focusX - x.get()) * part);
      y.set(focusY - (focusY - y.get()) * part);
      scale.set(next);
    },
    onFinalize: () => {
      'worklet';
      settle();
    },
  });
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: (event) => {
      'worklet';
      const next = scale.get() > 1.05 ? 1 : DOUBLE_TAP;
      const part = next / scale.get();
      const roomX = (width * next - side) / 2;
      const roomY = (height * next - side) / 2;
      const focusX = event.x - middleX;
      const focusY = event.y - middleY;
      x.set(withSpring(clamp(focusX - (focusX - x.get()) * part, -roomX, roomX), motion.settle));
      y.set(withSpring(clamp(focusY - (focusY - y.get()) * part, -roomY, roomY), motion.settle));
      scale.set(withSpring(next, motion.settle));
    },
  });
  const gesture = useSimultaneousGestures(pan, pinch, doubleTap);

  const moved = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));

  const save = async () => {
    setBusy(true);
    // From points of the screen to those of the picture.
    const points = 1 / (fit * scale.get());
    const cut = Math.round(side * points);
    const place = (whole: number, by: number) =>
      Math.round(Math.min(whole - cut, Math.max(0, whole / 2 - by * points - cut / 2)));
    try {
      const picture = await HolyPlayer.cropPicture(
        params.uri,
        place(wide, x.get()),
        place(tall, y.get()),
        cut,
      );
      if (params.trackId) {
        router.dismissTo({ pathname: '/song', params: { id: params.trackId, cover: picture } });
        return;
      }
      await setCover(Number(params.playlistId), picture);
      close();
    } catch (error) {
      setBusy(false);
      showToast({ key: errorKey(error) });
    }
  };

  return (
    <View style={styles.screen}>
      <GestureDetector gesture={gesture}>
        <View style={StyleSheet.absoluteFill}>
          <Animated.View
            style={[
              styles.picture,
              { left: middleX - width / 2, top: middleY - height / 2, width, height },
              moved,
            ]}
          >
            <Image source={params.uri} contentFit="fill" accessible={false} style={StyleSheet.absoluteFill} />
          </Animated.View>
          <View
            pointerEvents="none"
            style={[
              styles.frame,
              {
                left: middleX - side / 2 - FRAME,
                top: middleY - side / 2 - FRAME,
                width: side + 2 * FRAME,
                height: side + 2 * FRAME,
              },
            ]}
          />
        </View>
      </GestureDetector>
      <View
        pointerEvents="box-none"
        style={
          isLying
            ? [styles.beside, { left: insets.left + GUTTER * 2 + side, right: insets.right + GUTTER }]
            : [styles.around, { paddingTop: insets.top + 22, paddingBottom: insets.bottom + 22 }]
        }
      >
        <View pointerEvents="none" style={!isLying && styles.centred}>
          <Text variant="title" accessibilityRole="header">
            {t('cover.title')}
          </Text>
          <Text variant="caption" tone="secondary" style={!isLying && styles.centredText}>
            {t('cover.hint')}
          </Text>
        </View>
        <View style={styles.answers}>
          <Button title={t('common.cancel')} onPress={() => router.back()} style={styles.answer} />
          <Button
            kind="primary"
            title={t('common.done')}
            isBusy={isBusy}
            onPress={() => void save()}
            style={styles.answer}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.background, overflow: 'hidden' },
  picture: { position: 'absolute' },
  frame: {
    position: 'absolute',
    borderWidth: FRAME,
    borderColor: 'rgba(11,9,12,0.76)',
    borderRadius: FRAME + radius.card,
  },
  around: { ...StyleSheet.absoluteFill, justifyContent: 'space-between', paddingHorizontal: GUTTER },
  beside: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center', gap: 28 },
  centred: { alignItems: 'center', gap: 4 },
  centredText: { textAlign: 'center' },
  answers: { flexDirection: 'row', gap: 12 },
  answer: { flex: 1 },
});
