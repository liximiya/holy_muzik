import { Text as NativeText, type TextProps } from 'react-native';

import { color, typography } from '@/theme';

interface Props extends TextProps {
  variant?: keyof typeof typography;
  tone?: 'text' | 'secondary' | 'tertiary';
  align?: 'left' | 'center';
}

export function Text({ variant = 'body', tone = 'text', align, style, ...props }: Props) {
  return (
    <NativeText
      // The layout survives large system fonts up to this scale; beyond it rows would overlap.
      maxFontSizeMultiplier={1.35}
      {...props}
      style={[typography[variant], { color: color[tone] }, align && { textAlign: align }, style]}
    />
  );
}
