import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import HolyPlayer from 'holy-player';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FavouritesCard } from '@/components/import/FavouritesCard';
import { sheetStyles } from '@/components/sheets/styles';
import { Button } from '@/components/ui/Button';
import { Glass } from '@/components/ui/Glass';
import { Paper, Paste } from '@/components/ui/icons';
import { Screen } from '@/components/ui/Screen';
import { ServiceMark, type MarkedService } from '@/components/ui/ServiceMark';
import { Text } from '@/components/ui/Text';
import { BELOW_BAR, TopBar } from '@/components/ui/TopBar';
import { useDock } from '@/hooks/useDock';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { errorKey, useLanguage, useT } from '@/i18n';
import { sourceName } from '@/i18n/sourceName';
import { formatDate } from '@/lib/format';
import { showToast } from '@/lib/toast';
import { bringLists } from '@/services/import/bringLists';
import { listsIn, WANTED_FILES, type FoundList } from '@/services/import/files';
import { parseTextList, withoutRepeats } from '@/services/import/textList';
import { openText } from '@/services/openText';
import { color, GUTTER } from '@/theme';

/** Whose links are understood. */
const LINKED: readonly MarkedService[] = ['spotify', 'apple', 'yandex', 'youtube', 'soundcloud', 'deezer'];

/** Bringing music over: all the liked songs, a playlist with a link, or a plain list. */
export default function ImportScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { contentPadding } = useDock();
  const keyboard = useKeyboardHeight();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [isListFocused, setListFocused] = useState(false);
  const [isScrolled, setScrolled] = useState(false);
  // The list is at the bottom, right where the keyboard appears.
  const showList = () => {
    if (keyboard > 0 && isListFocused) scroll.current?.scrollToEnd();
  };
  useEffect(showList, [keyboard, isListFocused]);
  return (
    <Screen over={<TopBar title={t('import.title')} isScrolled={isScrolled} />}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={showList}
        onScroll={({ nativeEvent }) => setScrolled(nativeEvent.contentOffset.y > 40)}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + BELOW_BAR + 12,
            paddingBottom: Math.max(contentPadding, insets.bottom + keyboard + 24),
          },
        ]}
      >
        <Text variant="display" accessibilityRole="header" style={styles.title}>
          {t('import.title')}
        </Text>
        <FavouritesCard />
        <ByLink />
        <ByList onFocusChange={setListFocused} />
      </ScrollView>
    </Screen>
  );
}

async function paste(onText: (text: string) => void): Promise<void> {
  const text = await Clipboard.getStringAsync();
  if (text) onText(text);
  else showToast({ key: 'toast.nothingInClipboard' });
}

function ByLink() {
  const t = useT();
  const router = useRouter();
  const [text, setText] = useState('');
  const [isBusy, setBusy] = useState(false);

  const open = (link: string) => {
    Keyboard.dismiss();
    setBusy(true);
    void openText(link, router).finally(() => setBusy(false));
  };

  return (
    <View style={styles.card}>
      <Glass />
      <Text variant="heading">{t('import.linkTitle')}</Text>
      <Text variant="caption" tone="secondary">
        {t('import.linkText')}
      </Text>
      <View
        accessible
        accessibilityLabel={LINKED.map((service) => sourceName(service, t)).join(', ')}
        style={styles.marks}
      >
        {LINKED.map((service) => (
          <ServiceMark key={service} service={service} size={36} />
        ))}
      </View>
      <TextInput
        value={text}
        onChangeText={setText}
        onSubmitEditing={() => open(text)}
        placeholder={t('import.linkPlaceholder')}
        placeholderTextColor={color.tertiary}
        selectionColor={color.text}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="go"
        style={sheetStyles.input}
      />
      <View style={styles.buttons}>
        <Button
          icon={Paste}
          title={t('import.paste')}
          onPress={() =>
            void paste((link) => {
              setText(link);
              open(link);
            })
          }
          style={styles.button}
        />
        <Button
          kind="primary"
          title={t('import.open')}
          isBusy={isBusy}
          disabled={!text.trim()}
          onPress={() => open(text)}
          style={styles.button}
        />
      </View>
    </View>
  );
}

function ByList({ onFocusChange }: { onFocusChange: (isFocused: boolean) => void }) {
  const t = useT();
  const language = useLanguage();
  const router = useRouter();
  const [text, setText] = useState('');
  const [progress, setProgress] = useState<{ done: number; found: number; total: number } | null>(null);
  const search = useRef<AbortController>(undefined);

  useEffect(() => () => search.current?.abort(), []);

  /** Looks for all these songs. The words on the screen follow, and leaving the page stops it. */
  const bring = async (lists: readonly FoundList[]) => {
    Keyboard.dismiss();
    const controller = new AbortController();
    search.current = controller;
    const total = lists.reduce((sum, { songs }) => sum + songs.length, 0);
    setProgress({ done: 0, found: 0, total });
    try {
      const { found, playlists } = await bringLists(
        lists,
        (done, found) => setProgress({ done, found, total }),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      showToast({ key: 'import.done', params: { found, total } });
      if (found === 0) return;
      const [id] = playlists;
      const isAlone = playlists.length === 1 && lists.length === 1;
      if (isAlone) router.replace({ pathname: '/playlist/[id]', params: { id: String(id) } });
      else router.dismissTo('/library');
    } catch (error) {
      showToast({ key: errorKey(error) });
    } finally {
      setProgress(null);
    }
  };

  const start = () => {
    const songs = withoutRepeats(parseTextList(text));
    const title = t('import.listName', { date: formatDate(new Date(), language) });
    if (songs.length > 0) void bring([{ title, isLiked: false, songs }]);
  };

  const pickFiles = async () => {
    try {
      const files = await HolyPlayer.pickTexts(WANTED_FILES);
      if (!files) return;
      const lists = files.flatMap(listsIn);
      if (lists.length > 0) await bring(lists);
      else showToast({ key: 'import.nothing' });
    } catch (error) {
      showToast({ key: errorKey(error) });
    }
  };

  return (
    <View style={styles.card}>
      <Glass />
      <Text variant="heading">{t('import.listTitle')}</Text>
      <Text variant="caption" tone="secondary">
        {t('import.listText')}
      </Text>
      <TextInput
        multiline
        value={text}
        onChangeText={setText}
        editable={!progress}
        onFocus={() => onFocusChange(true)}
        onBlur={() => onFocusChange(false)}
        placeholder={t('import.listPlaceholder')}
        placeholderTextColor={color.tertiary}
        selectionColor={color.text}
        autoCorrect={false}
        textAlignVertical="top"
        style={[sheetStyles.input, styles.list]}
      />
      {progress ? (
        <View style={styles.progress}>
          <View style={styles.rail}>
            <View style={[styles.fill, { width: `${(progress.done / progress.total) * 100}%` }]} />
          </View>
          <Text variant="caption" tone="secondary">
            {t('import.progress', { found: progress.found, total: progress.total })}
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.buttons}>
            <Button
              icon={Paste}
              title={t('import.paste')}
              onPress={() => void paste(setText)}
              style={styles.button}
            />
            <Button
              icon={Paper}
              title={t('import.file')}
              onPress={() => void pickFiles()}
              style={styles.button}
            />
          </View>
          <Button kind="primary" title={t('import.find')} disabled={!text.trim()} onPress={start} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: GUTTER - 6, gap: 16 },
  title: { paddingHorizontal: 6, paddingBottom: 8 },
  card: { gap: 12, padding: 18 },
  list: { height: 150 },
  marks: { flexDirection: 'row', gap: 10, paddingVertical: 2 },
  buttons: { flexDirection: 'row', gap: 10 },
  button: { flex: 1 },
  // As tall as the buttons it replaces.
  progress: { height: 48, justifyContent: 'center', gap: 8 },
  rail: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: color.faint },
  fill: { height: '100%', backgroundColor: color.text },
});
