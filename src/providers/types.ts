/** Services that can hand out audio. */
export type StreamSourceId = 'youtube' | 'soundcloud' | 'audius';

/** Services used only as catalogs: search, charts, playlists, covers. Their audio is never touched. */
export type CatalogSourceId = 'deezer' | 'apple' | 'spotify' | 'yandex';

/** `local` is the music that is already on the phone. */
export type SourceId = StreamSourceId | CatalogSourceId | 'local';

export interface Track {
  /** Globally unique: `${source}:${sourceId}`. */
  id: string;
  source: SourceId;
  sourceId: string;
  title: string;
  artist: string;
  album?: string;
  /** 0 when the service does not tell. */
  durationMs: number;
  artworkUrl?: string;
  explicit?: boolean;
  /** Play count reported by the service. */
  plays?: number;
}

/** The number of a file that has come from the user's phone begins so. It names the phone as well. */
export const RECEIVED = '@';

/** A file of the phone on another device of the user. Here it lies among the downloads. */
export const isReceived = ({ source, sourceId }: Pick<Track, 'source' | 'sourceId'>): boolean =>
  source === 'local' && sourceId.startsWith(RECEIVED);

/** A track in merged search results: one row, possibly found on several services. */
export interface MergedTrack extends Track {
  foundOn: SourceId[];
}

export type Quality = 'low' | 'high';

export interface AudioStream {
  url: string;
  kind: 'progressive' | 'hls';
  mimeType: string;
  headers?: Record<string, string>;
  /** Progressive only. Lets the player request the file in small ranges. */
  contentLength?: number;
  /** Identifies the encoding, so cached bytes of different encodings never mix. */
  formatKey: string;
  bitrate?: number;
  /** How much louder than the reference level the track is. Used for volume levelling. */
  loudnessDb?: number;
}

export type CollectionKind = 'playlist' | 'album' | 'artist' | 'chart';

/** Points at a playlist, album, artist or chart inside a service. */
export interface CollectionRef {
  source: SourceId;
  kind: CollectionKind;
  sourceId: string;
}

export interface CollectionSummary extends CollectionRef {
  title: string;
  subtitle?: string;
  artworkUrl?: string;
  trackCount?: number;
}

export interface Collection extends CollectionSummary {
  tracks: Track[];
  /** True when the service exposes only the beginning of the list without an account. */
  truncated: boolean;
}

export interface Release extends CollectionSummary {
  type: 'album' | 'single';
  /** `2026-12-18`, or only the year. */
  date: string;
}

/** The words of a song. */
export interface SongWords {
  /** When each line begins and ends; empty if the service does not know it. */
  lines: { startMs: number; endMs: number; text: string }[];
  plain: string | null;
}

/** Everything a service tells about an artist. */
export interface ArtistProfile {
  source: SourceId;
  sourceId: string;
  name: string;
  artworkUrl?: string;
  /** People who listened to them during the last month. */
  listeners?: number;
  /** Songs, the best known first. */
  tracks: Track[];
  /** Albums and singles, the newest first. */
  releases: Release[];
  /** Records of other people with this artist on them. */
  appearsOn: Release[];
  playlists: CollectionSummary[];
  similar: CollectionSummary[];
}

/** An artist a service puts next to another one. */
export interface SimilarArtist {
  source: SourceId;
  sourceId: string;
  name: string;
  /** In the words of the service: `rusrap`, `metal`. Empty if it does not tell. */
  genres: string[];
  artworkUrl?: string;
}

/** What a pasted link points to. */
export type LinkTarget =
  { type: 'track'; source: SourceId; sourceId: string } | { type: 'collection'; ref: CollectionRef };

export interface RequestOptions {
  limit?: number;
  signal?: AbortSignal;
}

export interface FavouritesOptions {
  /** What has been found by now. `total` is 0 if the service does not tell. */
  onFound?: (found: readonly Track[], total: number) => void;
  signal?: AbortSignal;
}

/** Somebody who listens to music in a service. */
export interface Listener {
  /** What `getFavourites` knows them by. */
  id: string;
  name: string;
  /** Unlike the name, nobody else has it. */
  address?: string;
  artworkUrl?: string;
  /** How many songs they like. */
  likes?: number;
}

/**
 * One music service. To add a new one, implement this interface and register it
 * in `src/providers/registry.ts`. Everything except `id`, `name` and
 * `searchTracks` is optional: implement what the service can do without a key.
 */
export interface IMusicProvider {
  readonly id: SourceId;
  readonly name: string;

  searchTracks(query: string, options?: RequestOptions): Promise<Track[]>;

  /**
   * Audio for a track of this service: the best option first, then fallbacks.
   * A generator, because the next option is requested only when the previous one
   * turned out not to play. Finish by throwing if nothing is available.
   */
  getStreams?(track: Track, quality: Quality, signal?: AbortSignal): AsyncGenerator<AudioStream, void, void>;

  /** Endless "more like this". */
  getRadio?(track: Track, signal?: AbortSignal): Promise<Track[]>;

  /** Recognises this service's links. Must not touch the network. */
  parseLink?(url: URL): LinkTarget | null;

  getTrack?(sourceId: string, signal?: AbortSignal): Promise<Track>;

  /** Only for services whose lists come without covers of the songs. */
  getArtwork?(track: Track, signal?: AbortSignal): Promise<string | undefined>;

  getCollection?(ref: CollectionRef, signal?: AbortSignal): Promise<Collection>;

  getArtist?(sourceId: string, signal?: AbortSignal): Promise<ArtistProfile>;

  /** Artists listened to by the same people, the closest first. */
  getSimilarArtists?(artistId: string, signal?: AbortSignal): Promise<SimilarArtist[]>;

  /** The best known songs of an artist. */
  getHits?(artistId: string, limit: number, signal?: AbortSignal): Promise<Track[]>;

  /** The last albums and singles of an artist, the newest first. */
  getLatest?(artistId: string, limit: number, signal?: AbortSignal): Promise<Release[]>;

  /**
   * Everything a listener of this service has liked, the newest first. `profile` is what they
   * can copy there: a link to their page, or their name in it.
   */
  getFavourites?(profile: string, options?: FavouritesOptions): Promise<Track[]>;
  /** Listeners with such a name: hardly anybody remembers the address of their own page. */
  findListeners?(name: string, signal?: AbortSignal): Promise<Listener[]>;

  searchCollections?(
    kind: CollectionKind,
    query: string,
    options?: RequestOptions,
  ): Promise<CollectionSummary[]>;
}

export type ProviderErrorCode = 'network' | 'http' | 'not_found' | 'unavailable' | 'unsupported' | 'parse';

export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    readonly source: SourceId | 'lyrics' | 'app',
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export function trackId(source: SourceId, sourceId: string): string {
  return `${source}:${sourceId}`;
}
