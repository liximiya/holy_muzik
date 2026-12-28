import { ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { color } from '@/theme';

import { Panel } from './Panel';
import { useWords, type Words } from './words';

/** Several ways are separated with a comma. */
const LIST: [keyof Words, string][] = [
  ['play', '␣'],
  ['seek', '← →'],
  ['skip', 'Ctrl ← →'],
  ['volume', 'Ctrl ↑ ↓'],
  ['mute', 'M'],
  ['like', 'L'],
  ['shuffle', 'S'],
  ['repeat', 'R'],
  ['player', 'P'],
  ['lyrics', 'T'],
  ['queue', 'Q'],
  ['search', 'Ctrl F'],
  ['tabs', 'Ctrl 1 2 3'],
  ['paste', 'Ctrl V'],
  ['mini', 'Ctrl M'],
  ['equalizer', 'E'],
  ['full', 'F'],
  ['settings', 'Ctrl ,'],
  ['back', 'Esc'],
  ['menu', 'rightClick'],
];

export function Keys() {
  const words = useWords();
  return (
    <Panel title={words.list} width={820}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={styles.list}>
          {LIST.map(([name, keys]) => (
            <View key={name} style={styles.row}>
              <Text tone="secondary" style={styles.name}>
                {words[name]}
              </Text>
              {(keys === 'rightClick' ? [words.rightClick] : keys.split(' ')).map((key) => (
                <View key={key} style={styles.key}>
                  <Text variant="label">{key === '␣' ? words.space : key}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </Panel>
  );
}

const styles = StyleSheet.create({
  list: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 36, rowGap: 4 },
  row: { flexGrow: 1, flexBasis: 320, minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flex: 1 },
  key: {
    minWidth: 32,
    height: 32,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    backgroundColor: color.control,
  },
});
