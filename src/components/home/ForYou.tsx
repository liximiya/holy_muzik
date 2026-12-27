import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { PartView } from 'holy-player';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { Row } from '@/components/lists/Row';
import { Glass } from '@/components/ui/Glass';
import { ChevronRight, Heart, Sparkles } from '@/components/ui/icons';
import { SectionTitle } from '@/components/ui/Section';
import { Text } from '@/components/ui/Text';
import { Touchable } from '@/components/ui/Touchable';
import type { Mix } from '@/db/taste';
import { useMixes } from '@/hooks/useMixes';
import { useTint } from '@/hooks/useTint';
import { useT } from '@/i18n';
import { mixName, mixNote, mixNames } from '@/i18n/mixName';
import { useMaking } from '@/services/taste/mixes';
import { knowsTaste } from '@/services/taste/portrait';
import { color, GUTTER, motion } from '@/theme';

import { MeltedPicture } from './MeltedPicture';

const WIDTH = 172;
const HEIGHT = 226;
const CORNER = 26;

/** Playlists put together for the user. Before there are any, what is needed for them. */
export function ForYou() {
  const t = useT();
  const mixes = useMixes();
  const isMaking = useMaking(({ part }) => part !== null);
  const isEmpty = mixes?.length === 0;
  const { data: isKnown } = useQuery({
    queryKey: ['library', 'mixes', 'taste'],
    queryFn: knowsTaste,
    enabled: isEmpty && !isMaking,
  });
  if (!mixes) return null;
  if (isEmpty && !isMaking) return isKnown === false ? <Question /> : null;
  // The most interesting ones are still on their way.
  const isWaiting = isMaking && !mixes.some(({ id }) => id === 'week');
  return (
    <PartView>
      <SectionTitle title={t('home.forYou')} />
      <Row
        items={mixes}
        keyOf={(mix) => mix.id}
        width={WIDTH}
        height={HEIGHT}
        gap={12}
        side={GUTTER - 6}
        first={isWaiting && <Making />}
      >
        {(mix) => <MixCard mix={mix} />}
      </Row>
    </PartView>
  );
}

function MixCard({ mix }: { mix: Mix }) {
  const t = useT();
  const router = useRouter();
  const tint = useTint(mix.artworkUrl);
  const title = mixName(mix.id, t);
  const isAboutPeople = mix.id === 'week' || mix.id.startsWith('day.');
  const note = isAboutPeople ? mixNames(mix, t) : mixNote(mix, t);
  return (
    <PartView isPicture style={styles.size}>
      <Touchable
        accessibilityLabel={`${title}, ${note}`}
        onPress={() => router.push({ pathname: '/mix', params: { id: mix.id } })}
        style={[styles.size, styles.card]}
      >
        <MeltedPicture url={mix.artworkUrl} height={HEIGHT} surface={tint?.surface ?? color.ink} />
        <View style={styles.words}>
          <Text numberOfLines={2} style={styles.title}>
            {title}
          </Text>
          <Text variant="caption" tone="secondary" numberOfLines={2}>
            {note}
          </Text>
        </View>
        <Glass radius={CORNER} milk={0} rim={0.9} />
      </Touchable>
    </PartView>
  );
}

/** The first time it takes a minute or two. */
function Making() {
  const t = useT();
  const part = useMaking((state) => state.part ?? 0);
  const line = useAnimatedStyle(() => ({
    transform: [{ scaleX: withTiming(0.05 + part * 0.95, { duration: 900, easing: motion.easeOut }) }],
  }));
  return (
    <View style={[styles.size, styles.making]}>
      <Glass radius={CORNER} />
      <Sparkles size={34} />
      <Text style={styles.title}>{t('home.making')}</Text>
      <View style={styles.track}>
        <Animated.View style={[styles.line, line]} />
      </View>
    </View>
  );
}

function Question() {
  const t = useT();
  const router = useRouter();
  return (
    <Touchable
      accessibilityLabel={t('taste.title')}
      onPress={() => router.push('/taste')}
      style={styles.question}
    >
      <Glass />
      <Heart size={28} isFilled />
      <View style={styles.names}>
        <Text variant="heading">{t('taste.title')}</Text>
        <Text variant="caption" tone="secondary">
          {t('taste.hint')}
        </Text>
      </View>
      <ChevronRight size={20} color={color.secondary} />
    </Touchable>
  );
}

const styles = StyleSheet.create({
  size: { width: WIDTH, height: HEIGHT },
  card: { borderRadius: CORNER, overflow: 'hidden', backgroundColor: color.raised },
  words: { position: 'absolute', left: 14, right: 12, bottom: 14, gap: 3 },
  title: { fontSize: 19, lineHeight: 23, fontWeight: '700', letterSpacing: -0.4 },
  making: { padding: 16, gap: 14, justifyContent: 'flex-end' },
  question: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginHorizontal: GUTTER - 6,
    padding: 20,
  },
  names: { flex: 1, gap: 3 },
  track: { height: 4, borderRadius: 2, backgroundColor: color.faint, overflow: 'hidden' },
  line: { height: 4, borderRadius: 2, backgroundColor: color.text, transformOrigin: 'left' },
});
