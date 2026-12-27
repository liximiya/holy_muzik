import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useT } from '@/i18n';
import { wait } from '@/lib/wait';
import { closeSheet, type Question } from '@/store/sheet';

import { sheetStyles } from './styles';

export function QuestionSheet({ title, note, action, onAgree }: Question) {
  const t = useT();
  return (
    <>
      <Text variant="title" numberOfLines={3} style={sheetStyles.title}>
        {title}
      </Text>
      <Text tone="secondary" style={styles.note}>
        {note}
      </Text>
      <View style={styles.answers}>
        <Button title={t('common.cancel')} onPress={closeSheet} style={styles.answer} />
        <Button
          kind="primary"
          title={action}
          onPress={() => {
            closeSheet();
            // The sheet leaves at once, however much work there is.
            void wait(0).then(onAgree);
          }}
          style={styles.answer}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  note: { paddingHorizontal: 22, paddingBottom: 22 },
  answers: { flexDirection: 'row', gap: 12, paddingHorizontal: 22, paddingBottom: 6 },
  answer: { flex: 1 },
});
