import { Image } from 'expo-image';
import { MeltView } from 'holy-player';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cover } from '@/components/ui/Cover';
import { Text } from '@/components/ui/Text';
import { useRoom } from '@/hooks/useDock';
import { artworkAt } from '@/lib/artwork';
import { GUTTER, radius } from '@/theme';

interface Props {
  title: string;
  subtitle?: string;
  artworkUrl?: string | null;
  /** The row of buttons under the title. */
  children?: ReactNode;
}

/** The beginning of an album or a playlist: its cover as a thing lying on its own colours. */
export function Hero({ title, subtitle, artworkUrl, children }: Props) {
  const { width, height } = useRoom();
  const insets = useSafeAreaInsets();
  const isWide = width >= 600;
  const side = Math.min(width * 0.62, height * 0.36, 340);
  const cover = artworkUrl ? (
    <View style={[styles.shadow, { borderRadius: radius.card }]}>
      <Cover url={artworkUrl} size={side} previewSize={148} radius={radius.card} />
    </View>
  ) : null;
  return (
    <View style={{ paddingTop: insets.top + 64 }}>
      <View style={isWide && styles.beside}>
        {cover && <View style={isWide ? styles.left : styles.middle}>{cover}</View>}
        <View style={isWide && styles.fill}>
          <View style={styles.names}>
            <Text variant="display" accessibilityRole="header" numberOfLines={3}>
              {title}
            </Text>
            {subtitle ? (
              <Text tone="secondary" numberOfLines={2}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          {children}
        </View>
      </View>
    </View>
  );
}

/** On a wide screen the picture is no wider than this part of its height: a face must fit in. */
const WIDEST = 1.35;

/** A photo from edge to edge that melts into the colours of the page. */
export function Picture({ url, width, height }: { url?: string | null; width: number; height: number }) {
  const [broken, setBroken] = useState<string>();
  const beside = Math.max(0, width - height * WIDEST);
  if (!url || url === broken) return null;
  return (
    <MeltView fromTop={0} fromBottom={height * 0.62} style={[StyleSheet.absoluteFill, { left: beside }]}>
      <Image
        source={artworkAt(url, Math.max(width - beside, height) * 1.6)}
        placeholder={artworkAt(url, 296)}
        placeholderContentFit="cover"
        contentFit="cover"
        contentPosition="top"
        transition={250}
        accessible={false}
        onError={() => setBroken(url)}
        style={StyleSheet.absoluteFill}
      />
    </MeltView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  beside: { flexDirection: 'row', alignItems: 'flex-end', paddingLeft: GUTTER },
  left: { paddingBottom: 16 },
  middle: { alignItems: 'center', paddingBottom: 24 },
  shadow: { boxShadow: '0 22 50 -6 rgba(0,0,0,0.45)' },
  names: { paddingHorizontal: GUTTER, gap: 4 },
});
