import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Glass } from '@/components/ui/Glass';
import { Text } from '@/components/ui/Text';
import { Touchable } from '@/components/ui/Touchable';
import { useT } from '@/i18n';
import { moodGroups, MOODS, type MoodId } from '@/services/moods';
import { useGenres } from '@/services/taste/genres';
import { GUTTER } from '@/theme';

const HEIGHT = 46;

/** Moods, genres and decades as drops of coloured glass, each in its own light. */
export function Moods() {
  const t = useT();
  const favourites = useGenres((state) => state.genres);
  return (
    <View style={styles.groups}>
      {moodGroups(favourites).map(({ id, moods }) => (
        <View key={id} style={styles.group}>
          <Text variant="heading" accessibilityRole="header">
            {t(`moods.${id}`)}
          </Text>
          <View style={styles.drops}>
            {moods.map((mood) => (
              <Drop key={mood} id={mood} />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function Drop({ id }: { id: MoodId }) {
  const t = useT();
  const router = useRouter();
  return (
    <Touchable
      accessibilityLabel={t(`mood.${id}`)}
      pressedScale={0.94}
      onPress={() => router.push({ pathname: '/mood', params: { id } })}
      style={styles.drop}
    >
      <Glass radius={HEIGHT / 2} tint={MOODS[id].light} depth={0.36} milk={0.1} />
      <Text variant="label">{t(`mood.${id}`)}</Text>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  groups: { paddingHorizontal: GUTTER, paddingTop: 22, gap: 28 },
  group: { gap: 12 },
  drops: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  drop: { height: HEIGHT, justifyContent: 'center', paddingHorizontal: 18 },
});
