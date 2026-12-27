import { useEffect, useState, type RefObject } from 'react';
import { Keyboard, Pressable, StyleSheet, TextInput, type TextInputInstance } from 'react-native';

import { useT } from '@/i18n';
import { useLook } from '@/services/player/look';
import { color, GUTTER, typography } from '@/theme';

import { Glass } from './Glass';
import { IconButton } from './IconButton';
import { Close, Search } from './icons';

const HEIGHT = 56;
const START = { start: 0, end: 0 };

interface Props {
  input: RefObject<TextInputInstance | null>;
  text: string;
  placeholder: string;
  onChange: (text: string) => void;
  onSubmit?: () => void;
}

/** The brightest glass on the page: nobody should have to look for the place to look for music. */
export function SearchField({ input, text, placeholder, onChange, onSubmit }: Props) {
  const t = useT();
  const halo = useLook((state) => state.halo);
  const [isTyping, setTyping] = useState(false);

  // "Back" hides the keyboard but leaves the cursor in the field, and then a tap on the tab
  // would not bring the keyboard again.
  useEffect(() => {
    const hidden = Keyboard.addListener('keyboardDidHide', () => input.current?.blur());
    return () => hidden.remove();
  }, [input]);

  return (
    <Pressable accessible={false} onPress={() => input.current?.focus()} style={styles.field}>
      <Glass
        radius={HEIGHT / 2}
        tint={isTyping ? halo : undefined}
        depth={0.22}
        milk={isTyping ? 0.3 : 0.24}
      />
      <Search size={24} strokeWidth={2.3} />
      <TextInput
        ref={input}
        value={text}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        onFocus={() => setTyping(true)}
        onBlur={() => setTyping(false)}
        // A long line is read from its beginning; the field itself would show the end.
        selection={isTyping ? undefined : START}
        placeholder={placeholder}
        accessibilityLabel={placeholder}
        placeholderTextColor={color.secondary}
        cursorColor={halo}
        selectionColor="rgba(255,255,255,0.3)"
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        maxFontSizeMultiplier={1.15}
        style={styles.input}
      />
      {text.length > 0 && (
        <IconButton
          icon={Close}
          label={t('common.clear')}
          onPress={() => {
            onChange('');
            input.current?.focus();
          }}
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: {
    height: HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: GUTTER - 6,
    marginBottom: 8,
    paddingLeft: 19,
    paddingRight: 6,
  },
  input: {
    ...typography.heading,
    lineHeight: undefined,
    flex: 1,
    alignSelf: 'stretch',
    paddingVertical: 0,
    paddingHorizontal: 0,
    color: color.text,
  },
});
