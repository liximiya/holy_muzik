import { useLocalSearchParams, useRouter } from 'expo-router';
import HolyPlayer from 'holy-player';
import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
  type TextInputInstance,
  type TextInputProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Cover } from '@/components/ui/Cover';
import { Glass } from '@/components/ui/Glass';
import { Picture } from '@/components/ui/icons';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { TopBar } from '@/components/ui/TopBar';
import { Touchable } from '@/components/ui/Touchable';
import { useClosePage } from '@/hooks/useClosePage';
import { useDock } from '@/hooks/useDock';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { useTint } from '@/hooks/useTint';
import { errorKey, useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import type { Track } from '@/providers/types';
import { chooseSongCover, editSong, restoreSong } from '@/services/phoneChanges';
import { usePhoneMusic } from '@/services/phoneMusic';
import { color, GUTTER, radius, typography } from '@/theme';

const COVER = 176;
const LONGEST = 200;
/** Air between the fields and the keyboard. */
const AIR = 16;

type Params = { id: string; /** A picture that has just been cut out for it. */ cover?: string };

/** The user calls a song of the phone in their own way. */
export default function SongScreen() {
  const { id, cover } = useLocalSearchParams<Params>();
  const { data } = usePhoneMusic();
  const track = data?.songs.find((song) => song.id === id);
  if (!track) return <Screen over={<TopBar title="" isScrolled={false} />}>{null}</Screen>;
  return <Editor track={track} cover={cover} isEdited={data?.edited.has(id) ?? false} />;
}

function Editor({ track, cover, isEdited }: { track: Track; cover?: string; isEdited: boolean }) {
  const t = useT();
  const router = useRouter();
  const close = useClosePage();
  const insets = useSafeAreaInsets();
  const { contentPadding } = useDock();
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist);
  const [isBusy, setBusy] = useState(false);
  const artistField = useRef<TextInputInstance>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const fieldsEnd = useRef(0);
  const keyboard = useKeyboardHeight();
  const window = useWindowDimensions();
  const picture = cover ?? track.artworkUrl;
  const tint = useTint(picture);
  const isChanged = title.trim() !== track.title || artist.trim() !== track.artist || cover !== undefined;

  // A picture that was cut out but not kept is of no use to anybody.
  const isKept = useRef(false);
  useEffect(
    () => () => {
      if (cover && !isKept.current) void HolyPlayer.forgetPicture(cover);
    },
    [cover],
  );

  // On a small screen the keyboard would lie over the fields.
  const covered = insets.bottom + keyboard;
  useEffect(() => {
    if (keyboard === 0) return;
    scroll.current?.scrollTo({ y: Math.max(0, fieldsEnd.current + AIR - (window.height - covered)) });
  }, [keyboard, covered, window.height]);

  const act = async (work: () => Promise<void>) => {
    Keyboard.dismiss();
    setBusy(true);
    try {
      await work();
      close();
    } catch (error) {
      setBusy(false);
      showToast({ key: errorKey(error) });
    }
  };
  const save = () => {
    isKept.current = true;
    return editSong(track, { title, artist, cover });
  };

  return (
    <Screen mesh={tint?.mesh} over={<TopBar title={t('phone.edit')} />}>
      <ScrollView
        ref={scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 78, paddingBottom: Math.max(contentPadding, covered + AIR) },
        ]}
      >
        <Touchable
          accessibilityLabel={t('playlist.changeCover')}
          onPress={() =>
            void chooseSongCover(track.id, router).catch((error: unknown) =>
              showToast({ key: errorKey(error) }),
            )
          }
          style={styles.cover}
        >
          <Cover url={picture} size={COVER} radius={radius.card} />
          <View style={styles.badge}>
            <Glass radius={23} depth={0.5} />
            <Picture size={22} />
          </View>
        </Touchable>
        <View
          style={styles.card}
          onLayout={({ nativeEvent: { layout } }) => (fieldsEnd.current = layout.y + layout.height)}
        >
          <Glass />
          <Field
            label={t('playlist.name')}
            value={title}
            onChangeText={setTitle}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => artistField.current?.focus()}
          />
          <View style={styles.line} />
          <Field
            ref={artistField}
            label={t('search.artist')}
            value={artist}
            onChangeText={setArtist}
            returnKeyType="done"
            onSubmitEditing={() => Keyboard.dismiss()}
          />
        </View>
        <Text variant="caption" tone="secondary" style={styles.note}>
          {t('phone.editNote')}
        </Text>
        <View style={styles.answers}>
          {isEdited && (
            <Button
              title={t('phone.restore')}
              disabled={isBusy}
              onPress={() => void act(() => restoreSong(track))}
              style={styles.answer}
            />
          )}
          <Button
            kind="primary"
            title={t('common.done')}
            isBusy={isBusy}
            disabled={!isChanged || !title.trim()}
            onPress={() => void act(save)}
            style={styles.answer}
          />
        </View>
      </ScrollView>
    </Screen>
  );
}

interface FieldProps extends TextInputProps {
  label: string;
  ref?: RefObject<TextInputInstance | null>;
}

function Field({ label, ...props }: FieldProps) {
  return (
    <View style={styles.field}>
      <Text variant="micro" tone="secondary">
        {label}
      </Text>
      <TextInput
        {...props}
        accessibilityLabel={label}
        selectionColor="rgba(255,255,255,0.3)"
        cursorColor={color.text}
        maxLength={LONGEST}
        maxFontSizeMultiplier={1.2}
        style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: GUTTER - 6, gap: 16 },
  cover: { alignSelf: 'center', marginBottom: 8 },
  badge: {
    position: 'absolute',
    right: -10,
    bottom: -10,
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { borderRadius: radius.card, overflow: 'hidden' },
  field: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 4 },
  line: { height: StyleSheet.hairlineWidth, marginLeft: 18, backgroundColor: color.pressed },
  input: {
    ...typography.heading,
    lineHeight: undefined,
    minHeight: 40,
    paddingVertical: 4,
    paddingHorizontal: 0,
    color: color.text,
  },
  note: { paddingHorizontal: 18 },
  answers: { flexDirection: 'row', gap: 12, paddingTop: 4 },
  answer: { flex: 1 },
});
