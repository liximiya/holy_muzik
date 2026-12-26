import { StyleSheet } from 'react-native';

import { color, radius, typography } from '@/theme';

export const sheetStyles = StyleSheet.create({
  title: { paddingHorizontal: 22, paddingTop: 4, paddingBottom: 10 },
  form: { paddingHorizontal: 22, gap: 14, paddingBottom: 6 },
  input: {
    ...typography.body,
    fontSize: 16,
    minHeight: 50,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.control,
    color: color.text,
    backgroundColor: color.pressed,
  },
});
