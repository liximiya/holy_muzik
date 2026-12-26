import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { color } from '@/theme';

import type { Icon as IconType } from './icons';
import { Text } from './Text';

interface Props {
  icon: IconType;
  title: string;
  hint?: string;
  action?: ReactNode;
}

export function Empty({ icon: Icon, title, hint, action }: Props) {
  return (
    <View style={styles.box}>
      <Icon size={38} color={color.tertiary} strokeWidth={1.5} />
      <Text variant="heading" align="center">
        {title}
      </Text>
      {hint && (
        <Text tone="secondary" align="center" style={styles.hint}>
          {hint}
        </Text>
      )}
      {action && <View style={styles.action}>{action}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', paddingHorizontal: 40, paddingVertical: 56, gap: 10 },
  hint: { maxWidth: 320 },
  action: { marginTop: 10 },
});
