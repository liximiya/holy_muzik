import { queryOptions, useQueries, useQuery } from '@tanstack/react-query';

import { titlesOf } from '@/db/taste';
import { cache } from '@/lib/cache';
import {
  artistKey,
  blendTracks,
  guestsIn,
  isNamedLike,
  isUnsureName,
  piecesOf,
  singersIn,
  songName,
  type ArtistPiece,
} from '@/providers/matching';
import { deezer, providerOf, yandex } from '@/providers/registry';
import {
  ProviderError,
  type ArtistProfile,
  type CollectionRef,
  type CollectionSummary,
  type IMusicProvider,
  type SourceId,
  type Track,
} from '@/providers/types';
import { isSourceEnabled } from '@/store/settings';

const HOUR = 60 * 60_000;
const MONTH = 30 * 24 * HOUR;

type Found = Pick<CollectionSummary, 'source' | 'sourceId' | 'title' | 'artworkUrl'>;

const placeOf = (name: string) => `who.${artistKey(name)}`;

/** What is known about an artist without asking anybody. */
export function savedArtist(name: string): Found | null {
  const saved = cache.get(placeOf(name));
  return saved ? (JSON.parse(saved) as Found) : null;
}

/** The user has pointed at the artist: among those of the same name this one is meant. */
export function rememberArtist(name: string, { source, sourceId, title, artworkUrl }: Found): void {
  cache.set(placeOf(name), JSON.stringify({ source, sourceId, title, artworkUrl }), MONTH);
}

const MOST_NAMESAKES = 4;
const SONGS_TO_COMPARE = 40;

/**
 * Several artists may share a name, and the best known one comes first. If the user knows songs
 * by somebody of this name, whoever sings them is the right one.
 */
async function tellApart(
  provider: IMusicProvider,
  namesakes: readonly CollectionSummary[],
  songs: readonly string[],
  signal?: AbortSignal,
): Promise<CollectionSummary | undefined> {
  if (namesakes.length < 2 || songs.length === 0 || !provider.getHits) return namesakes[0];
  const known = new Set(songs.map(songName));
  for (const one of namesakes.slice(0, MOST_NAMESAKES)) {
    const own = await provider.getHits(one.sourceId, SONGS_TO_COMPARE, signal);
    if (own.some(({ title }) => known.has(songName(title)))) return one;
  }
  return namesakes[0];
}

/**
 * Where the page of an artist is. Yandex knows more about each, Deezer knows the rest of the world.
 * `song` is one of theirs, if there is any at hand.
 */
export async function findArtist(name: string, signal?: AbortSignal, song?: string): Promise<Found | null> {
  const saved = savedArtist(name);
  if (saved) return saved;
  // «Miyagi & Эндшпиль» are one artist, «Lady Gaga & Bruno Mars» are two.
  const names = [...new Set([name, name.split(/\s+(?:&|\+|и|and)\s+/i)[0] ?? name])];
  let failure: unknown;
  for (const wanted of names) {
    for (const provider of [yandex, deezer]) {
      if (!isSourceEnabled(provider.id)) continue;
      try {
        const found = await provider.searchCollections('artist', wanted, { limit: 6, signal });
        const namesakes = found.filter(({ title }) => isNamedLike(wanted, title));
        const songs = namesakes.length > 1 ? await titlesOf(name) : [];
        const artist = await tellApart(provider, namesakes, song ? [song, ...songs] : songs, signal);
        if (!artist) continue;
        rememberArtist(name, artist);
        return artist;
      } catch (error) {
        if (signal?.aborted) throw error;
        failure = error;
      }
    }
  }
  if (failure) throw failure;
  return null;
}

/** A name with «&» inside: several artists, unless a catalog knows somebody who is called just so. */
async function areSeveral(name: string, signal?: AbortSignal): Promise<boolean> {
  return !isNamedLike(name, (await findArtist(name, signal))?.title);
}

/** The line of artists in pieces, each of them apart. Until it is known who is one, unsure names stay together. */
export function useArtistPieces(artist: string, isNeeded = true): ArtistPiece[] {
  const unsure = singersIn(artist).filter(isUnsureName);
  const answers = useQueries({
    queries: unsure.map((name) => ({
      queryKey: ['areSeveral', artistKey(name)],
      queryFn: ({ signal }: { signal: AbortSignal }) => areSeveral(name, signal),
      staleTime: Infinity,
      retry: 1,
      enabled: isNeeded,
    })),
  });
  return piecesOf(
    artist,
    unsure.filter((_, index) => answers[index]?.data),
  );
}

/** Everybody who sings the song, those whom only its title names after the others. */
export function useSingers({ artist, title }: Pick<Track, 'artist' | 'title'>): string[] {
  const pieces = [...useArtistPieces(artist), ...useArtistPieces(guestsIn(title))];
  const names = pieces.flatMap(({ name }) => name ?? []);
  return [...new Map(names.map((name) => [artistKey(name), name])).values()];
}

export interface ArtistAddress {
  name: string;
  /** Present when the artist was chosen from a list, not guessed by name. */
  ref?: Pick<CollectionRef, 'source' | 'sourceId'>;
  /** The song from which the user has come. */
  song?: string;
}

/** Where anybody may have put a song. */
const EVERYBODY: readonly SourceId[] = ['local', 'youtube', 'soundcloud', 'audius'];

/** An artist whom no catalog knows still has songs: they are the whole page. */
async function pageOfSongs(name: string, signal?: AbortSignal): Promise<ArtistProfile> {
  const answers = await Promise.allSettled(
    EVERYBODY.filter(isSourceEnabled).map((source) =>
      providerOf(source).searchTracks(name, { limit: 30, signal }),
    ),
  );
  const isTheirs = ({ artist }: Track) => singersIn(artist).some((one) => isNamedLike(name, one));
  const tracks = blendTracks(
    answers.map((answer) => ({
      weight: 1,
      tracks: answer.status === 'fulfilled' ? answer.value.filter(isTheirs) : [],
    })),
  );
  if (tracks[0]) {
    const { source, artworkUrl } = tracks[0];
    const nothing = { releases: [], appearsOn: [], playlists: [], similar: [] };
    return { source, sourceId: '', name, artworkUrl, tracks, ...nothing };
  }
  const failure = answers.find((answer) => answer.status === 'rejected');
  throw failure?.reason ?? new ProviderError('not_found', 'app', `Nobody knows ${name}`);
}

async function loadArtist({ name, ref, song }: ArtistAddress, signal?: AbortSignal): Promise<ArtistProfile> {
  const own = ref && providerOf(ref.source).getArtist ? ref : null;
  const place = own ?? (await findArtist(name, signal, song));
  const provider = place && providerOf(place.source);
  if (!place || !provider?.getArtist) return pageOfSongs(name, signal);
  return provider.getArtist(place.sourceId, signal);
}

export function artistQuery(address: ArtistAddress) {
  return queryOptions({
    queryKey: ['artist', address.ref?.source ?? '', address.ref?.sourceId ?? artistKey(address.name)],
    queryFn: ({ signal }) => loadArtist(address, signal),
    staleTime: 6 * HOUR,
  });
}

/**
 * A photo for a name; asked for once a month, and only for the names on the screen. Null if there is
 * none. `song` is one of theirs, if there is any at hand.
 */
export function useArtistPhoto(name: string, song?: string): string | null | undefined {
  const { data, isPending } = useQuery({
    queryKey: ['artistPhoto', artistKey(name)],
    queryFn: ({ signal }) => findArtist(name, signal, song),
    staleTime: Infinity,
    retry: 1,
  });
  return isPending ? undefined : (data?.artworkUrl ?? null);
}
