import { usePathname } from 'expo-router';
import { ZoneView } from 'holy-player';
import { useEffect, useMemo } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeOutDown, FadeOutLeft } from 'react-native-reanimated';

import { Drop } from '@/components/dock/Drop';
import { RAIL_CORNER } from '@/components/dock/Tabs';
import { Appear } from '@/components/ui/Appear';
import { IconButton } from '@/components/ui/IconButton';
import {
  AddToList,
  Close,
  Download,
  Heart,
  Play,
  PlayNext,
  RemoveFromList,
  Trash,
  type Icon,
} from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import { Touchable } from '@/components/ui/Touchable';
import { useDock } from '@/hooks/useDock';
import { errorKey, useT, type MessageKey } from '@/i18n';
import { showToast } from '@/lib/toast';
import { isReceived, type Track } from '@/providers/types';
import { download, removeDownloads } from '@/services/downloads';
import { playNext, playTracks } from '@/services/player/controller';
import { removeSongs } from '@/services/playlists';
import { chooseAll, chosenIn, stopChoosing, useChoice, type ChoiceList } from '@/store/choice';
import { useDownloads } from '@/store/downloads';
import { changeLikes, useLikes } from '@/store/likes';
import { openSheet } from '@/store/sheet';
import { color, motion, size } from '@/theme';

interface Action {
  icon: Icon;
  title: MessageKey;
  /** What a screen reader says, if the icon tells more than the word. */
  label?: MessageKey;
  isFilled?: boolean;
  onPress: () => void;
}

/** An upright bar lower than this has room for the signs only. */
const WITH_WORDS = 400;

/** What can be done with several songs at once. It takes the place of the song and the tabs. */
export function ChoiceBar() {
  const list = useChoice((state) => state.list);
  const { choice, isRail } = useDock();
  // Another page is open, and this list is not on it.
  const path = usePathname();
  useEffect(() => stopChoosing, [path]);
  useEffect(() => {
    if (!list) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      stopChoosing();
      return true;
    });
    return () => subscription.remove();
  }, [list]);
  if (!list) return null;
  return (
    <Animated.View
      exiting={(isRail ? FadeOutLeft : FadeOutDown).duration(motion.quick).easing(motion.easeOut)}
      style={[styles.bar, choice]}
    >
      <Appear x={isRail ? -25 : 0} y={isRail ? 0 : 25} duration={320} style={styles.fill}>
        <Drop corner={isRail ? RAIL_CORNER : undefined}>
          <ZoneView isAside style={styles.inside}>
            <Inside list={list} isUpright={isRail} hasWords={!isRail || choice.height >= WITH_WORDS} />
          </ZoneView>
        </Drop>
      </Appear>
    </Animated.View>
  );
}

interface Shape {
  /** Along the left edge of a wide screen, where the list is not covered by it. */
  isUpright: boolean;
  hasWords: boolean;
}

function Inside({ list, ...shape }: { list: ChoiceList } & Shape) {
  const ids = useChoice((state) => state.ids);
  const songs = useMemo(() => chosenIn({ list, ids }), [list, ids]);
  return (
    <>
      <Head count={songs.length} isAll={songs.length === list.tracks.length} isUpright={shape.isUpright} />
      <Actions list={list} songs={songs} {...shape} />
    </>
  );
}

function Head({ count, isAll, isUpright }: { count: number; isAll: boolean; isUpright: boolean }) {
  const t = useT();
  return (
    <View style={isUpright ? styles.top : styles.head}>
      <IconButton icon={Close} label={t('choice.stop')} iconSize={22} onPress={stopChoosing} />
      <Text
        variant={isUpright ? 'micro' : 'heading'}
        numberOfLines={1}
        accessibilityLiveRegion="polite"
        style={[styles.count, !isUpright && styles.fill]}
      >
        {t('common.tracks', { count })}
      </Text>
      <Touchable
        disabled={isAll}
        hitSlop={4}
        onPress={chooseAll}
        style={[styles.all, isUpright && styles.allUpright]}
      >
        <Text variant={isUpright ? 'caption' : 'label'}>{t('choice.all')}</Text>
      </Touchable>
    </View>
  );
}

function Actions({
  list,
  songs,
  isUpright,
  hasWords,
}: { list: ChoiceList; songs: readonly Track[] } & Shape) {
  const t = useT();
  const areLiked = useLikes((state) => songs.every(({ id }) => state.ids.has(id)));
  const areHere = useDownloads(({ items }) => songs.every((song) => isKept(song, items[song.id]?.status)));
  const { title, playlistId } = list;

  /** The choice has served its purpose. */
  const act = (work: () => Promise<unknown>) => () => {
    stopChoosing();
    work().catch((error: unknown) => showToast({ key: errorKey(error) }));
  };
  /** Many songs are not taken away by one careless touch. */
  const ask = (question: MessageKey, note: MessageKey, work: () => Promise<unknown>) =>
    songs.length === 1
      ? act(work)
      : () =>
          openSheet({
            kind: 'question',
            title: t(question, { count: songs.length }),
            note: t(note),
            action: t(question === 'collection.removeQuestion' ? 'common.delete' : 'common.remove'),
            onAgree: act(work),
          });

  const mine = songs.filter(({ source }) => source !== 'local');
  const areOfPhone = mine.length === 0 && songs.length > 0 && !songs.some(isReceived);
  const actions: (Action | false)[] = [
    { icon: Play, title: 'choice.play', isFilled: true, onPress: act(() => playTracks(songs, 0, { title })) },
    {
      icon: PlayNext,
      title: 'choice.next',
      onPress: act(async () => {
        await playNext(songs);
        showToast({ key: 'toast.playNext', params: { count: songs.length } });
      }),
    },
    {
      icon: AddToList,
      title: 'choice.playlist',
      // It ends when they have been added: the user may still change their mind.
      onPress: () => openSheet({ kind: 'choosePlaylist', tracks: songs }),
    },
    areLiked
      ? {
          icon: Heart,
          title: 'choice.like',
          label: 'choice.unlike',
          isFilled: true,
          onPress: ask('choice.unlikeQuestion', 'choice.unlikeNote', () => changeLikes(songs, false)),
        }
      : {
          icon: Heart,
          title: 'choice.like',
          onPress: act(async () => {
            await changeLikes(songs, true);
            showToast({ key: 'toast.liked', params: { count: songs.length } });
          }),
        },
    mine.length > 0 &&
      (areHere
        ? {
            icon: Trash,
            title: 'choice.removeDownload',
            onPress: ask('collection.removeQuestion', 'collection.removeNote', () =>
              removeDownloads(mine.map(({ id }) => id)),
            ),
          }
        : {
            icon: Download,
            title: 'choice.download',
            onPress: act(async () => {
              const count = await download(mine);
              if (count > 0) showToast({ key: 'toast.downloading', params: { count } });
            }),
          }),
    areOfPhone &&
      playlistId === undefined && {
        icon: Trash,
        title: 'choice.removeDownload',
        onPress: () => openSheet({ kind: 'removePhoneSongs', tracks: songs }),
      },
    playlistId !== undefined && {
      icon: RemoveFromList,
      title: 'choice.remove',
      onPress: ask('choice.removeQuestion', 'choice.removeNote', () =>
        removeSongs(
          playlistId,
          songs.map(({ id }) => id),
        ),
      ),
    },
  ];
  return (
    <View style={isUpright ? styles.column : styles.actions}>
      {actions.map(
        (action) =>
          action && (
            <Pressable
              key={action.title}
              accessibilityRole="button"
              accessibilityLabel={t(action.label ?? action.title)}
              android_ripple={{ color: color.pressed, borderless: true, radius: 34 }}
              onPress={action.onPress}
              style={styles.action}
            >
              <action.icon size={25} color={color.text} isFilled={action.isFilled} />
              {hasWords && (
                <Text variant="micro" numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.word}>
                  {t(action.title)}
                </Text>
              )}
            </Pressable>
          ),
      )}
    </View>
  );
}

function isKept({ source }: Track, status: string | undefined): boolean {
  return source === 'local' || status === 'done';
}

const styles = StyleSheet.create({
  bar: { position: 'absolute' },
  inside: { flex: 1 },
  fill: { flex: 1 },
  head: {
    height: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    paddingHorizontal: 10,
  },
  top: { alignItems: 'center', paddingTop: 4, paddingBottom: 6 },
  count: { fontVariant: ['tabular-nums'] },
  all: {
    height: 36,
    justifyContent: 'center',
    borderRadius: 18,
    paddingHorizontal: 16,
    backgroundColor: color.control,
  },
  allUpright: { height: 30, marginTop: 6, paddingHorizontal: 14, borderRadius: 15 },
  column: { flex: 1, paddingHorizontal: 4, paddingBottom: 6 },
  actions: { flex: 1, flexDirection: 'row', paddingHorizontal: 4, paddingBottom: 6 },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 20 },
  // Six of them stand side by side on a narrow phone.
  word: { letterSpacing: -0.2 },
});
