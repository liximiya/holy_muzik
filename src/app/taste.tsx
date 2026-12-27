import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { FIRST } from 'holy-player';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type TextInputInstance } from 'react-native';
import Animated, { css, cubicBezier } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { List } from '@/components/lists/List';
import { Button } from '@/components/ui/Button';
import { Cover } from '@/components/ui/Cover';
import { Empty } from '@/components/ui/Empty';
import { Failure } from '@/components/ui/Failure';
import { IconButton } from '@/components/ui/IconButton';
import { Check, ChevronLeft, Search } from '@/components/ui/icons';
import { Screen } from '@/components/ui/Screen';
import { SearchField } from '@/components/ui/SearchField';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import { Touchable } from '@/components/ui/Touchable';
import { UnderHeader } from '@/components/ui/UnderHeader';
import { allOpinions } from '@/db/taste';
import { useClosePage } from '@/hooks/useClosePage';
import { useIsLandscape, useRoom } from '@/hooks/useDock';
import { useT } from '@/i18n';
import { device } from '@/lib/device';
import { useSettled } from '@/services/search';
import {
  faceId,
  facesFor,
  facesIn,
  facesNear,
  isSameFace,
  ownFaces,
  popularFaces,
  rememberFaces,
  type Face,
} from '@/services/taste/acquaint';
import { remakeMixes } from '@/services/taste/mixes';
import { knowsTaste } from '@/services/taste/portrait';
import { color, GUTTER, semibold, size as sizes } from '@/theme';

const HOUR = 60 * 60_000;
/** Whoever has just come has to name at least so many. */
const FEWEST = 3;
const GAP = 14;

/** The user tells the app whom they listen to. Next to everybody chosen those like them appear. */
export default function TasteScreen() {
  const { data } = useQuery({
    queryKey: ['library', 'mixes', 'faces'],
    queryFn: async () => ({
      before: facesIn(await allOpinions()),
      own: await ownFaces(),
      isKnown: await knowsTaste(),
    }),
    gcTime: 0,
    staleTime: Infinity,
  });
  return <Screen melt={0}>{data && <Faces {...data} />}</Screen>;
}

function Faces({ before, own, isKnown }: { before: Face[]; own: Face[]; isKnown: boolean }) {
  const t = useT();
  const router = useRouter();
  const close = useClosePage();
  const insets = useSafeAreaInsets();
  const { width } = useRoom();
  const input = useRef<TextInputInstance>(null);
  const [text, setText] = useState('');
  const query = useSettled(text.trim());
  const isSearch = text.trim().length > 1;

  const popular = useQuery({
    queryKey: ['faces'],
    queryFn: ({ signal }) => popularFaces(signal),
    staleTime: HOUR,
  });
  const found = useQuery({
    queryKey: ['faces', query.toLowerCase()],
    queryFn: ({ signal }) => facesFor(query, signal),
    enabled: query.length > 1,
    staleTime: HOUR,
  });

  const [chosen, setChosen] = useState<ReadonlyMap<string, Face>>(
    () => new Map(before.map((face) => [face.key, face])),
  );
  /** Those who came out of the search go first, then the favourites. */
  const [first, setFirst] = useState<readonly Face[]>(() => [...before, ...own]);
  const [near, setNear] = useState<ReadonlyMap<string, Face[]>>(new Map());
  const faces = useMemo(() => {
    const all = new Map<string, Face>();
    const add = (face: Face) => {
      if (!face.key || all.has(face.key)) return;
      all.set(face.key, face);
      near.get(face.key)?.forEach(add);
    };
    [...first, ...(popular.data ?? [])].forEach(add);
    return [...all.values()];
  }, [first, near, popular.data]);

  const asked = isSearch ? found : popular;
  const shown = isSearch ? found.data : faces;
  const isChosen = (face: Face) => {
    const one = chosen.get(face.key);
    return one !== undefined && isSameFace(one, face);
  };
  const toggle = useCallback(
    (face: Face) => {
      const one = chosen.get(face.key);
      const isNew = !one || !isSameFace(one, face);
      const now = new Map(chosen);
      if (isNew) now.set(face.key, face);
      else now.delete(face.key);
      setChosen(now);
      if (!isNew) return;
      if (isSearch) {
        setText('');
        // Without the keyboard there is room for the neighbours, and the button is in sight.
        input.current?.blur();
        setFirst([face, ...first.filter(({ key }) => key !== face.key)]);
      }
      if (near.has(face.key)) return;
      const isShown = (key: string) => faces.some((other) => other.key === key);
      facesNear(face, isShown)
        .then((found) => setNear((known) => new Map(known).set(face.key, found)))
        .catch(() => undefined);
    },
    [chosen, faces, first, isSearch, near],
  );

  const left = isKnown ? 0 : Math.max(0, FEWEST - chosen.size);
  const [isSaving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    const hasChanged = await rememberFaces(before, [...chosen.values()]).catch(() => false);
    // The playlists are made while the user looks at the home page.
    if (hasChanged) void remakeMixes();
    close();
  };

  const columns = Math.max(3, Math.floor(width / 136));
  const cell = (width - (GUTTER - GAP / 2) * 2) / columns;
  const bottom = Math.max(insets.bottom, 12) + 8;
  // A low screen has no height to give away: everything stands in the bar, and a remote gets there too.
  const isLow = useIsLandscape();
  const names = (
    <View style={isLow ? styles.beside : styles.names}>
      <Text variant={isLow ? 'title' : 'display'} accessibilityRole="header">
        {t('taste.title')}
      </Text>
      <Text variant={isLow ? 'caption' : 'body'} tone="secondary">
        {t(isKnown ? 'taste.hintKnown' : 'taste.hint')}
      </Text>
    </View>
  );
  const end =
    left > 0 ? (
      <View style={[styles.done, styles.left]}>
        <Text variant="label">{t('taste.left', { count: left })}</Text>
      </View>
    ) : (
      <Button
        kind="primary"
        title={t(isKnown ? 'common.done' : 'taste.done')}
        isBusy={isSaving}
        onPress={() => void save()}
        style={styles.done}
      />
    );
  return (
    <>
      <View style={{ paddingTop: insets.top + 6 }}>
        <View style={styles.bar}>
          {!device.isTv && (
            <IconButton icon={ChevronLeft} label={t('common.back')} isRaised onPress={() => router.back()} />
          )}
          {isLow && names}
          {isLow && end}
        </View>
        {!isLow && names}
        <SearchField input={input} text={text} placeholder={t('taste.search')} onChange={setText} />
      </View>
      <UnderHeader>
        {shown && shown.length > 0 ? (
          <List
            // Every answer is shown from its beginning.
            key={`${columns} ${isSearch ? query : ''}`}
            data={shown}
            extraData={chosen}
            numColumns={columns}
            keyExtractor={faceId}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: GUTTER - GAP / 2,
              paddingTop: 14,
              paddingBottom: isLow ? 24 : bottom + BUTTON + 34,
            }}
            renderItem={({ item, index }) => (
              <FaceCard
                face={item}
                width={cell}
                isFirst={index === 0}
                isChosen={isChosen(item)}
                onPress={toggle}
              />
            )}
          />
        ) : asked.error ? (
          <Failure error={asked.error} onRetry={() => void asked.refetch()} />
        ) : isSearch && found.data && text.trim() === query ? (
          <Empty icon={Search} title={t('search.nothing')} hint={t('search.nothingHint')} />
        ) : (
          <Spinner size={34} style={styles.waiting} />
        )}
      </UnderHeader>
      {!isLow && (
        <>
          <View pointerEvents="none" style={[styles.shade, { height: bottom + BUTTON + 60 }]} />
          <View style={[styles.below, { bottom }]}>{end}</View>
        </>
      )}
    </>
  );
}

const FaceCard = memo(function FaceCard({
  face,
  width,
  isFirst,
  isChosen,
  onPress,
}: {
  face: Face;
  width: number;
  isFirst: boolean;
  isChosen: boolean;
  onPress: (face: Face) => void;
}) {
  const side = width - GAP;
  return (
    <Touchable
      nativeID={isFirst ? FIRST : undefined}
      accessibilityRole="checkbox"
      accessibilityLabel={face.name}
      accessibilityState={{ checked: isChosen }}
      pressedScale={0.94}
      onPress={() => onPress(face)}
      style={[styles.face, { width }]}
    >
      <View style={{ width: side, height: side }}>
        <Animated.View key={face.key} style={[marks.photo, isChosen ? marks.near : marks.whole]}>
          <Cover url={face.artworkUrl} size={side} isFace />
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.ring,
            { borderRadius: side / 2 },
            marks.ring,
            isChosen ? marks.on : marks.off,
          ]}
        />
        <Animated.View style={[styles.mark, marks.ring, isChosen ? marks.on : marks.off]}>
          <Check size={17} color={color.ink} strokeWidth={3} />
        </Animated.View>
      </View>
      <Text variant="caption" align="center" numberOfLines={2} style={styles.name}>
        {face.name}
      </Text>
    </Touchable>
  );
});

const BUTTON = 54;

const styles = StyleSheet.create({
  bar: {
    minHeight: sizes.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 6,
    paddingHorizontal: 14,
  },
  beside: { flex: 1, gap: 1 },
  names: { paddingHorizontal: GUTTER, paddingBottom: 16, gap: 4 },
  face: { alignItems: 'center', gap: 8, paddingBottom: 18 },
  name: { fontWeight: semibold, paddingHorizontal: 4 },
  ring: { borderWidth: 3, borderColor: color.text },
  mark: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.text,
  },
  waiting: { paddingTop: 40 },
  shade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundImage: 'linear-gradient(0deg, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.42) 50%, rgba(0,0,0,0) 100%)',
  },
  below: { position: 'absolute', left: GUTTER, right: GUTTER },
  done: { minHeight: BUTTON, minWidth: 180, paddingHorizontal: 26 },
  left: {
    borderRadius: BUTTON / 2,
    borderWidth: 1,
    borderColor: color.hairline,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.sheet,
  },
});

const marks = css.create({
  photo: {
    transitionProperty: 'transform',
    transitionDuration: 260,
    transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
  },
  near: { transform: [{ scale: 0.88 }] },
  whole: { transform: [{ scale: 1 }] },
  ring: {
    transitionProperty: ['opacity', 'transform'],
    transitionDuration: 240,
    transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
  },
  on: { opacity: 1, transform: [{ scale: 1 }] },
  off: { opacity: 0, transform: [{ scale: 0.8 }] },
});
