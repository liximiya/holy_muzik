import { useRouter } from 'expo-router';

import { tracksOfMix, type Mix } from '@/db/taste';
import { useT } from '@/i18n';
import { mixName, mixNames } from '@/i18n/mixName';
import type { Collection, CollectionSummary, Track } from '@/providers/types';
import { fetchCollection } from '@/services/collections';
import { moodTracks, type MoodId } from '@/services/moods';
import { openCollection } from '@/services/openArtist';
import { playTracks, togglePlay } from '@/services/player/controller';
import { usePlayer } from '@/store/player';

import type { StageItem } from './StageCard';

interface Sources {
  /** Playlists put together for the user. */
  mixes: readonly Mix[] | undefined;
  /** The song the user has put on last, and what is like it. */
  seed: Track | undefined;
  similar: readonly Track[];
  release: CollectionSummary | undefined;
  chart: Collection | undefined;
  season: MoodId;
  seasonal: readonly CollectionSummary[];
  showcase: readonly CollectionSummary[];
}

/** The rest of them lie on their own shelf below. */
const ON_STAGE = ['week', 'day.1'];

/** What is worth a large card today: something of the user's own first, then what everybody listens to. */
export function useStageItems(sources: Sources): readonly StageItem[] {
  const t = useT();
  const router = useRouter();
  const { mixes, seed, similar, release, chart, season, seasonal, showcase } = sources;
  const playing = usePlayer((state) => (state.wantsToPlay ? state.queueTitle : null));

  /** The card starts its music, and the same button stops it. */
  const card = (
    item: Omit<StageItem, 'isPlaying' | 'onPlay'>,
    queueTitle: string,
    load: () => Promise<readonly Track[]>,
    isOffered = false,
  ): StageItem => ({
    ...item,
    isPlaying: playing === queueTitle,
    onPlay: async () => {
      if (usePlayer.getState().queueTitle === queueTitle) return togglePlay();
      const tracks = await load();
      if (tracks.length > 0) await playTracks(tracks, 0, { title: queueTitle, isOffered });
    },
  });

  const items: StageItem[] = [];
  for (const mix of mixes?.filter(({ id }) => ON_STAGE.includes(id)) ?? []) {
    const title = mixName(mix.id, t);
    items.push(
      card(
        {
          key: mix.id,
          kind: t('stage.mix'),
          title,
          subtitle: mixNames(mix, t),
          artworkUrl: mix.artworkUrl ?? undefined,
          onOpen: () => router.push({ pathname: '/mix', params: { id: mix.id } }),
        },
        title,
        () => tracksOfMix(mix.id),
        true,
      ),
    );
  }
  const first = similar.find(({ artworkUrl }) => artworkUrl && artworkUrl !== seed?.artworkUrl);
  if (seed && first) {
    const title = t('home.similar', { title: seed.title });
    const play = () => playTracks(similar, 0, { title, isOffered: true });
    items.push(
      card(
        {
          key: 'similar',
          kind: t('stage.similar'),
          title: seed.title,
          subtitle: [...new Set(similar.map(({ artist }) => artist))].slice(0, 3).join(', '),
          artworkUrl: first.artworkUrl,
          onOpen: () => void play(),
        },
        title,
        async () => similar,
        true,
      ),
    );
  }
  if (release) {
    items.push(
      card(
        {
          key: 'release',
          kind: t('stage.release'),
          title: release.title,
          subtitle: release.subtitle,
          artworkUrl: release.artworkUrl,
          onOpen: () => openCollection(release, router),
        },
        release.title,
        async () => (await fetchCollection(release)).tracks,
      ),
    );
  }
  const leader = chart?.tracks[0];
  if (chart && leader) {
    items.push(
      card(
        {
          key: 'chart',
          kind: t('stage.chart'),
          title: t('home.chart'),
          subtitle: chart.tracks
            .slice(0, 3)
            .map(({ title }) => title)
            .join(', '),
          artworkUrl: leader.artworkUrl,
          onOpen: () => openCollection(chart, router),
        },
        t('home.chart'),
        async () => chart.tracks,
      ),
    );
  }
  const mood = seasonal[0];
  if (mood) {
    items.push(
      card(
        {
          key: 'season',
          kind: t('stage.season'),
          title: t(`mood.${season}`),
          subtitle: t('moods.hint'),
          artworkUrl: mood.artworkUrl,
          onOpen: () => router.push({ pathname: '/mood', params: { id: season } }),
        },
        t(`mood.${season}`),
        () => moodTracks(season),
      ),
    );
  }
  const playlist = showcase.find(({ artworkUrl }) => artworkUrl);
  if (playlist) {
    items.push(
      card(
        {
          key: 'playlist',
          kind: t('stage.playlist'),
          title: playlist.title,
          subtitle: playlist.subtitle,
          artworkUrl: playlist.artworkUrl,
          onOpen: () => openCollection(playlist, router),
        },
        playlist.title,
        async () => (await fetchCollection(playlist)).tracks,
      ),
    );
  }
  return items;
}
