import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { sheetStyles } from '@/components/sheets/styles';
import { Button } from '@/components/ui/Button';
import { Cover } from '@/components/ui/Cover';
import { Glass } from '@/components/ui/Glass';
import { ChevronRight, Paste } from '@/components/ui/icons';
import { ServiceMark } from '@/components/ui/ServiceMark';
import { Text } from '@/components/ui/Text';
import { errorKey, useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import { providerOf } from '@/providers/registry';
import type { Listener } from '@/providers/types';
import type { OpenProfile } from '@/services/import/favourites';
import { findUrl } from '@/services/import/links';
import { color, GUTTER, radius } from '@/theme';

const FACE = 46;

interface Props {
  source: OpenProfile;
  paddingTop: number;
  paddingBottom: number;
  /** Gets a link to the profile, or what the service itself calls the user. */
  onStart: (profile: string) => void;
}

/** Whose favourite songs to take: by a name, and where a name is not enough, by a link. */
export function ProfileForm({ source, paddingTop, paddingBottom, onStart }: Props) {
  const t = useT();
  const [text, setText] = useState('');
  const [isBusy, setBusy] = useState(false);
  const [people, setPeople] = useState<readonly Listener[]>([]);
  const provider = providerOf(source);
  const canFind = provider.findListeners !== undefined;

  const start = async (profile: string) => {
    if (!profile.trim()) return;
    Keyboard.dismiss();
    if (!canFind || findUrl(profile)) return onStart(profile);
    setBusy(true);
    try {
      const found = (await provider.findListeners?.(profile)) ?? [];
      setPeople(found);
      if (found.length === 0) showToast({ key: 'likes.nobody' });
    } catch (error) {
      showToast({ key: errorKey(error) });
    } finally {
      setBusy(false);
    }
  };
  const paste = async () => {
    const copied = await Clipboard.getStringAsync();
    if (!copied) return showToast({ key: 'toast.nothingInClipboard' });
    setText(copied);
    await start(copied);
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.content, { paddingTop, paddingBottom }]}
    >
      <View style={styles.card}>
        <Glass />
        <View style={styles.heading}>
          <ServiceMark service={source} size={56} />
          <View style={styles.names}>
            <Text variant="heading">{t('import.likesTitle')}</Text>
            <Text variant="caption" tone="secondary">
              {t(canFind ? 'likes.profileHint' : 'likes.loginHint')}
            </Text>
          </View>
        </View>
        <TextInput
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => void start(text)}
          placeholder={t(canFind ? 'likes.profile' : 'likes.login')}
          placeholderTextColor={color.tertiary}
          selectionColor={color.text}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          returnKeyType="go"
          style={sheetStyles.input}
        />
        <View style={styles.buttons}>
          <Button icon={Paste} title={t('import.paste')} onPress={() => void paste()} style={styles.button} />
          <Button
            kind="primary"
            title={t(canFind ? 'likes.find' : 'likes.start')}
            isBusy={isBusy}
            disabled={!text.trim()}
            onPress={() => void start(text)}
            style={styles.button}
          />
        </View>
      </View>
      {people.length > 0 && (
        <View style={[styles.card, styles.people]}>
          <Glass />
          <Text variant="heading" style={styles.who}>
            {t('likes.who')}
          </Text>
          {people.map(({ id, name, address, artworkUrl, likes }) => (
            <Pressable
              key={id}
              accessibilityRole="button"
              android_ripple={{ color: color.pressed }}
              onPress={() => onStart(id)}
              style={styles.person}
            >
              <Cover url={artworkUrl} size={FACE} radius={FACE / 2} />
              <View style={styles.names}>
                <Text numberOfLines={1}>{name}</Text>
                {(address ?? likes) !== undefined && (
                  <Text variant="caption" tone="secondary" numberOfLines={1}>
                    {[likes !== undefined && t('common.tracks', { count: likes }), address]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                )}
              </View>
              <ChevronRight size={20} color={color.tertiary} />
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: GUTTER - 6, gap: 16 },
  card: { gap: 12, padding: 18, borderRadius: radius.card, overflow: 'hidden' },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingBottom: 4 },
  buttons: { flexDirection: 'row', gap: 10 },
  button: { flex: 1 },
  people: { gap: 0, paddingHorizontal: 0, paddingBottom: 8 },
  who: { paddingHorizontal: 18, paddingBottom: 8 },
  person: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18 },
  names: { flex: 1, gap: 1 },
});
