import { Image } from 'expo-image';
import { useState } from 'react';
import { PixelRatio, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { artworkAt } from '@/lib/artwork';
import { color, radius as radii } from '@/theme';

interface Props {
  url: string | null | undefined;
  size: number;
  radius?: number;
  /** Shows the copy of this size, most likely already loaded, while the sharp one is on its way. */
  previewSize?: number;
  /** Used when the first address does not open. */
  spareUrl?: string | null;
  style?: StyleProp<ViewStyle>;
}

// 2× is already sharp for photographs; 3× only costs memory.
const DENSITY = Math.min(PixelRatio.get(), 2);

/** A cover downloaded and decoded at the size it is shown, never larger. What has none stays an empty tile. */
export function Cover({ url, size, radius = radii.cover, previewSize, spareUrl, style }: Props) {
  const preview = previewSize ? artworkAt(url ?? undefined, previewSize * DENSITY) : undefined;
  // A file may have no picture inside, and the phone may be offline.
  const [broken, setBroken] = useState<readonly string[]>([]);
  const source = [artworkAt(url ?? undefined, size * DENSITY), spareUrl].find(
    (address) => address && !broken.includes(address),
  );
  return (
    <View style={[styles.frame, { width: size, height: size, borderRadius: radius }, style]}>
      {source && (
        <Image
          source={source}
          recyclingKey={source}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          placeholder={preview}
          placeholderContentFit="cover"
          transition={null}
          accessible={false}
          onError={() => setBroken((known) => [...known.slice(-3), source])}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', backgroundColor: color.raised },
});
