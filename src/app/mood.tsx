import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { CoverGrid } from '@/components/lists/CoverGrid';
import { LightHeader } from '@/components/lists/LightHeader';
import { TopBar } from '@/components/lists/TrackListScreen';
import { Failure } from '@/components/ui/Failure';
import { Screen } from '@/components/ui/Screen';
import { Spinner } from '@/components/ui/Spinner';
import { errorKey, useT } from '@/i18n';
import { meshOf } from '@/lib/color';
import { showToast } from '@/lib/toast';
import { moodQuery, MOODS, moodTracks, type MoodId } from '@/services/moods';
import { openCollection } from '@/services/openArtist';
import { playTracks, togglePlay } from '@/services/player/controller';
import { useIsListPlaying } from '@/store/player';

/** After so many points of scrolling the name is out of sight. */
const NAME_GONE = 150;

/** A mood, a genre or a decade in its own colours: a mix of it and its playlists. */
export default function MoodScreen() {
  const t = useT();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: MoodId }>();
  const { data, error, refetch } = useQuery(moodQuery(id));
  const title = t(`mood.${id}`);
  const isMine = useIsListPlaying(title);
  const [isScrolled, setScrolled] = useState(false);
  const [isStarting, setStarting] = useState(false);

  const press = () => {
    if (isMine) return void togglePlay();
    setStarting(true);
    moodTracks(id)
      .then((tracks) => playTracks(tracks, 0, { title }))
      .catch((failure: unknown) => showToast({ key: errorKey(failure) }))
      .finally(() => setStarting(false));
  };

  return (
    <Screen mesh={meshOf(MOODS[id].light)} over={<TopBar title={title} isSolid={isScrolled} />}>
      <CoverGrid
        items={data?.map((item) => ({
          key: item.sourceId,
          title: item.title,
          subtitle: item.trackCount ? t('common.tracks', { count: item.trackCount }) : undefined,
          artworkUrl: item.artworkUrl,
          onPress: () => openCollection(item, router),
        }))}
        onScroll={(offset) => setScrolled(offset > NAME_GONE)}
        header={
          <LightHeader
            title={title}
            note={t(isStarting ? 'home.streamStart' : 'moods.hint')}
            tint={MOODS[id].light}
            isPlaying={isMine}
            isBusy={isStarting}
            onPress={press}
          />
        }
        empty={
          error ? (
            <Failure error={error} onRetry={() => void refetch()} />
          ) : (
            <Spinner size={34} style={styles.waiting} />
          )
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  waiting: { paddingTop: 40 },
});
