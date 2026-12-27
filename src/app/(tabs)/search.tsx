import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type TextInputInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CollectionRow } from '@/components/lists/CollectionRow';
import { List, useAnswerFromTop } from '@/components/lists/List';
import { CollectionShelf } from '@/components/lists/Shelf';
import { TrackRow } from '@/components/lists/TrackRow';
import { BestMatch } from '@/components/search/BestMatch';
import { Moods } from '@/components/search/Moods';
import { Button } from '@/components/ui/Button';
import { Empty } from '@/components/ui/Empty';
import { Failure } from '@/components/ui/Failure';
import { IconButton } from '@/components/ui/IconButton';
import { Clock, Close, Link, Search } from '@/components/ui/icons';
import { Pivots } from '@/components/ui/Pivots';
import { RowPlaceholders } from '@/components/ui/Placeholder';
import { Screen } from '@/components/ui/Screen';
import { SearchField } from '@/components/ui/SearchField';
import { SectionTitle } from '@/components/ui/Section';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import { UnderHeader } from '@/components/ui/UnderHeader';
import { useChoosing } from '@/hooks/useChoosing';
import { useDock } from '@/hooks/useDock';
import { useSides } from '@/hooks/useSides';
import { useT } from '@/i18n';
import { sourceName } from '@/i18n/sourceName';
import { SEARCHABLE } from '@/providers/registry';
import type { CollectionKind, CollectionSummary, MergedTrack, SourceId } from '@/providers/types';
import { isMusicLink } from '@/services/import/links';
import { openText } from '@/services/openText';
import { playTracks } from '@/services/player/controller';
import { useBestArtist, useCollectionSearch, useSettled, useTrackSearch } from '@/services/search';
import { noteInterest } from '@/services/taste/opinions';
import { forgetSearch, forgetSearches, rememberSearch, useRecentSearches } from '@/store/recentSearches';
import { useSettings } from '@/store/settings';
import { useOnTabPress } from '@/store/tabPress';
import { color, GUTTER, size } from '@/theme';

type Part = 'all' | 'songs' | Exclude<CollectionKind, 'chart'>;

const SHOWN_QUERIES = 4;

export default function SearchScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { q, focus } = useLocalSearchParams<{ q?: string; focus?: string }>();
  const [text, setText] = useState(q ?? '');
  const [part, setPart] = useState<Part>('all');
  const input = useRef<TextInputInstance>(null);
  useOnTabPress(
    1,
    useCallback(() => {
      input.current?.focus();
      input.current?.setSelection(text.length, text.length);
    }, [text.length]),
  );

  // From the long press on the icon of the app: straight to the keyboard.
  useEffect(() => {
    if (!focus) return;
    const timer = setTimeout(() => input.current?.focus(), 350);
    return () => clearTimeout(timer);
  }, [focus]);

  // Another screen may come here with a ready query.
  const [shownQ, setShownQ] = useState(q);
  if (q !== undefined && q !== shownQ) {
    setShownQ(q);
    setText(q);
    setPart('all');
  }

  // The first "back" returns to the beginning of the search, the next one leaves it.
  const isBack = useIsFocused() && text !== '';
  useEffect(() => {
    if (!isBack) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setText('');
      setPart('all');
      return true;
    });
    return () => subscription.remove();
  }, [isBack]);

  const query = useSettled(text.trim());
  const isLink = isMusicLink(text);
  const parts = [
    { value: 'all' as const, title: t('search.all') },
    { value: 'songs' as const, title: t('search.tracks') },
    { value: 'artist' as const, title: t('search.artists') },
    { value: 'album' as const, title: t('search.albums') },
    { value: 'playlist' as const, title: t('search.playlists') },
  ];
  return (
    <Screen melt={0} toEdges>
      <View style={{ paddingTop: insets.top + 14, paddingLeft: insets.left, paddingRight: insets.right }}>
        <SearchField
          input={input}
          text={text}
          placeholder={t('search.placeholder')}
          onChange={setText}
          onSubmit={() => rememberSearch(text)}
        />
        {!isLink && text.trim().length > 1 && <Pivots items={parts} value={part} onChange={setPart} />}
      </View>
      <UnderHeader>
        {isLink ? (
          <LinkCard text={text} />
        ) : text.trim().length < 2 ? (
          <Start onChoose={setText} />
        ) : part === 'all' || part === 'songs' ? (
          <Tracks key={part} query={query} isEverything={part === 'all'} />
        ) : (
          <Collections key={part} kind={part} query={query} />
        )}
      </UnderHeader>
    </Screen>
  );
}

/** The lists go to the edges of the screen, their rows do not. */
function useInside() {
  const { contentPadding } = useDock();
  const { left, right } = useSides();
  return { paddingBottom: contentPadding, paddingLeft: left, paddingRight: right };
}

/** Before the first letter: what was looked for lately, and music for those who do not know what they want. */
function Start({ onChoose }: { onChoose: (query: string) => void }) {
  const t = useT();
  const inside = useInside();
  const queries = useRecentSearches((state) => state.queries);
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={inside}
    >
      {queries.length > 0 && (
        <View style={styles.recents}>
          <Text variant="heading" accessibilityRole="header" style={styles.recentText}>
            {t('search.recent')}
          </Text>
          <Button title={t('search.clearRecent')} onPress={forgetSearches} style={styles.clear} />
        </View>
      )}
      {queries.slice(0, SHOWN_QUERIES).map((query) => (
        <Pressable
          key={query}
          accessibilityRole="button"
          android_ripple={{ color: color.pressed }}
          onPress={() => onChoose(query)}
          style={styles.recent}
        >
          <Clock size={20} color={color.tertiary} />
          <Text numberOfLines={1} style={styles.recentText}>
            {query}
          </Text>
          <IconButton
            icon={Close}
            iconSize={18}
            label={`${t('common.remove')}: ${query}`}
            tint={color.secondary}
            onPress={() => forgetSearch(query)}
          />
        </Pressable>
      ))}
      <Moods />
    </ScrollView>
  );
}

function LinkCard({ text }: { text: string }) {
  const t = useT();
  const router = useRouter();
  const [isBusy, setBusy] = useState(false);
  return (
    <Empty
      icon={Link}
      title={text.replace(/^https?:\/\//, '').slice(0, 70)}
      action={
        <Button
          kind="primary"
          title={t('search.openLink')}
          isBusy={isBusy}
          onPress={() => {
            Keyboard.dismiss();
            setBusy(true);
            void openText(text, router).finally(() => setBusy(false));
          }}
        />
      }
    />
  );
}

/** Something that was looked for is being opened. */
function onFound(query: string, { kind, title, artworkUrl }: CollectionSummary): void {
  rememberSearch(query);
  if (kind === 'artist') void noteInterest(title, artworkUrl).catch(() => undefined);
}

function Tracks({ query, isEverything }: { query: string; isEverything: boolean }) {
  const t = useT();
  const inside = useInside();
  const [source, setSource] = useState<SourceId | null>(null);
  const disabled = useSettings((state) => state.disabledSources);
  const { tracks, isByLyrics, isLoading, error, retry } = useTrackSearch(query, source);
  const { data: albums } = useCollectionSearch('album', query, isEverything && tracks.length > 0);
  const artist = useBestArtist(query, isEverything);
  const list = useAnswerFromTop<MergedTrack>(`${query}|${source}`);

  const shown = useRef(tracks);
  useEffect(() => {
    shown.current = tracks;
  }, [tracks]);
  const onPress = useCallback(
    (index: number) => {
      Keyboard.dismiss();
      rememberSearch(query);
      const title = t('search.from', { query });
      const track = shown.current[index];
      // What was found is mostly other versions of the same song. Similar music is a better
      // continuation, and it follows by itself when that is allowed in the settings.
      if (track && useSettings.getState().autoplay) void playTracks([track], 0, { title });
      else void playTracks(shown.current, index, { title });
    },
    [query, t],
  );

  const onChoose = useChoosing(tracks, t('search.from', { query }));

  const [first] = tracks;
  const best = artist ? (
    <BestMatch artist={artist} onOpen={() => onFound(query, artist)} />
  ) : isEverything && first ? (
    <BestMatch track={first} isByLyrics={isByLyrics} onPlay={() => onPress(0)} />
  ) : null;
  // The song shown large above is not repeated below it.
  const skipped = best && !artist ? 1 : 0;

  const sources = (
    <Pivots
      items={[
        { value: 'all', title: t('search.everywhere') },
        ...SEARCHABLE.filter((id) => !disabled.includes(id)).map((id) => ({
          value: id,
          title: sourceName(id, t),
        })),
      ]}
      value={source ?? 'all'}
      onChange={(id) => setSource(id === 'all' ? null : (id as SourceId))}
    />
  );

  return (
    <List
      ref={list}
      data={tracks.slice(skipped)}
      keyExtractor={(track) => track.id}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ListHeaderComponent={isEverything ? best : sources}
      ListEmptyComponent={
        isLoading ? (
          <RowPlaceholders />
        ) : error ? (
          <Failure error={error} onRetry={retry} />
        ) : best ? null : (
          <Empty icon={Search} title={t('search.nothing')} hint={t('search.nothingHint')} />
        )
      }
      ListFooterComponent={
        <View>
          {isLoading && tracks.length > 0 && <Spinner style={styles.more} />}
          {albums && albums.length > 0 && !isLoading && (
            <View style={styles.albums}>
              <SectionTitle title={t('search.albums')} />
              <CollectionShelf items={albums} />
            </View>
          )}
        </View>
      }
      contentContainerStyle={inside}
      renderItem={({ item, index }) => (
        <TrackRow
          track={item}
          index={index + skipped}
          // Where a song was found matters only to somebody who chooses between services.
          note={isEverything ? undefined : sourceName(item.source, t)}
          onPress={onPress}
          onChoose={onChoose}
        />
      )}
    />
  );
}

function Collections({ kind, query }: { kind: CollectionKind; query: string }) {
  const t = useT();
  const inside = useInside();
  const { data, isLoading, error, refetch } = useCollectionSearch(kind, query, true);
  const list = useAnswerFromTop<CollectionSummary>(query);
  return (
    <List
      ref={list}
      data={data}
      keyExtractor={(item) => `${item.source}:${item.sourceId}`}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={inside}
      ListEmptyComponent={
        isLoading || query.length < 2 ? (
          <RowPlaceholders />
        ) : error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Empty icon={Search} title={t('search.nothing')} />
        )
      }
      renderItem={({ item }) => <CollectionRow item={item} onOpen={() => onFound(query, item)} />}
    />
  );
}

const styles = StyleSheet.create({
  recents: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: GUTTER,
    paddingTop: 14,
    paddingBottom: 6,
  },
  clear: { minHeight: 40 },
  recent: {
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: GUTTER,
    paddingRight: GUTTER - 8,
  },
  recentText: { flex: 1 },
  more: { padding: 16 },
  albums: { marginTop: 18 },
});
