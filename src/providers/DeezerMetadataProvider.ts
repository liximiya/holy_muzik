import { getJson } from '@/lib/http';
import { at, list, num, str } from '@/lib/json';

import { rankByQuery } from './matching';
import {
  ProviderError,
  trackId,
  type ArtistProfile,
  type Collection,
  type CollectionKind,
  type CollectionRef,
  type CollectionSummary,
  type FavouritesOptions,
  type IMusicProvider,
  type Listener,
  type LinkTarget,
  type Release,
  type RequestOptions,
  type SimilarArtist,
  type Track,
} from './types';

const API = 'https://api.deezer.com';

/** Public catalog: search, albums, artists, charts and covers. Audio is never requested. */
export class DeezerMetadataProvider implements IMusicProvider {
  readonly id = 'deezer' as const;
  readonly name = 'Deezer';

  async searchTracks(query: string, { limit = 20, signal }: RequestOptions = {}): Promise<Track[]> {
    const json = await this.call(`/search?q=${encodeURIComponent(query)}&limit=${limit}`, signal);
    const rows = list(at(json, 'data'));
    const ranks = new Map(rows.map((row) => [str(at(row, 'id')), num(at(row, 'rank')) ?? 0]));
    return rankByQuery(query, parseTracks(rows), ({ sourceId }) => ranks.get(sourceId) ?? 0);
  }

  async searchCollections(
    kind: CollectionKind,
    query: string,
    { limit = 12, signal }: RequestOptions = {},
  ): Promise<CollectionSummary[]> {
    if (kind === 'chart') return [];
    const json = await this.call(`/search/${kind}?q=${encodeURIComponent(query)}&limit=${limit}`, signal);
    return parseCollections(kind, at(json, 'data'));
  }

  async getRadio(track: Track, signal?: AbortSignal): Promise<Track[]> {
    const artist = str(at(await this.call(`/track/${track.sourceId}`, signal), 'artist', 'id'));
    if (!artist) return [];
    return parseTracks(at(await this.call(`/artist/${artist}/radio?limit=40`, signal), 'data'));
  }

  async getTrack(sourceId: string, signal?: AbortSignal): Promise<Track> {
    const track = parseTrack(await this.call(`/track/${sourceId}`, signal));
    if (!track) throw new ProviderError('not_found', this.id, 'Track not found');
    return track;
  }

  async getCollection(ref: CollectionRef, signal?: AbortSignal): Promise<Collection> {
    if (ref.kind === 'artist') return this.getArtistTracks(ref, signal);
    if (ref.kind === 'chart') {
      const json = await this.call(`/chart/${ref.sourceId}/tracks?limit=100`, signal);
      return { ...ref, title: 'Deezer Top', tracks: parseTracks(at(json, 'data')), truncated: false };
    }

    const json = await this.call(`/${ref.kind}/${ref.sourceId}`, signal);
    const cover = coverOf(json);
    const fallback = { artworkUrl: cover, album: ref.kind === 'album' ? str(at(json, 'title')) : undefined };
    const tracks = parseTracks(at(json, 'tracks', 'data'), fallback);
    const total = num(at(json, 'nb_tracks')) ?? tracks.length;
    while (tracks.length < total && tracks.length < 1000) {
      const page = await this.call(
        `/${ref.kind}/${ref.sourceId}/tracks?index=${tracks.length}&limit=100`,
        signal,
      );
      const more = parseTracks(at(page, 'data'), fallback);
      if (more.length === 0) break;
      tracks.push(...more);
    }
    return {
      ...ref,
      title: str(at(json, 'title')) ?? 'Deezer',
      subtitle: str(at(json, 'artist', 'name')) ?? str(at(json, 'creator', 'name')),
      artworkUrl: cover,
      trackCount: total,
      tracks,
      truncated: false,
    };
  }

  async getArtist(sourceId: string, signal?: AbortSignal): Promise<ArtistProfile> {
    const [artist, top, albums, related] = await Promise.all([
      this.call(`/artist/${sourceId}`, signal),
      this.call(`/artist/${sourceId}/top?limit=50`, signal),
      this.call(`/artist/${sourceId}/albums?limit=100`, signal),
      this.call(`/artist/${sourceId}/related?limit=20`, signal),
    ]);
    return {
      source: this.id,
      sourceId,
      name: str(at(artist, 'name')) ?? 'Deezer',
      artworkUrl: str(at(artist, 'picture_xl')) ?? str(at(artist, 'picture_big')),
      tracks: parseTracks(at(top, 'data')),
      releases: parseReleases(at(albums, 'data')),
      appearsOn: [],
      playlists: [],
      similar: parseCollections('artist', at(related, 'data')),
    };
  }

  /** Whom the world listens to today. */
  async getPopularArtists(signal?: AbortSignal): Promise<CollectionSummary[]> {
    const json = await this.call('/chart/0/artists?limit=60', signal);
    return parseCollections('artist', at(json, 'data'));
  }

  async getSimilarArtists(artistId: string, signal?: AbortSignal): Promise<SimilarArtist[]> {
    const json = await this.call(`/artist/${artistId}/related?limit=30`, signal);
    return parseCollections('artist', at(json, 'data')).map(({ sourceId, title, artworkUrl }) => ({
      source: this.id,
      sourceId,
      name: title,
      genres: [],
      artworkUrl,
    }));
  }

  async getHits(artistId: string, limit: number, signal?: AbortSignal): Promise<Track[]> {
    return parseTracks(at(await this.call(`/artist/${artistId}/top?limit=${limit}`, signal), 'data'));
  }

  async getLatest(artistId: string, limit: number, signal?: AbortSignal): Promise<Release[]> {
    const json = await this.call(`/artist/${artistId}/albums?limit=100`, signal);
    return parseReleases(at(json, 'data')).slice(0, limit);
  }

  async getFavourites(profile: string, { onFound, signal }: FavouritesOptions = {}): Promise<Track[]> {
    const user = profile.match(/(?:profile|user)\/(\d+)/)?.[1] ?? profile.trim();
    if (!/^\d+$/.test(user)) throw new ProviderError('unsupported', this.id, 'Not a profile');
    const tracks: Track[] = [];
    for (let index = 0, total = 1; index < total; index += 100) {
      const json = await this.call(`/user/${user}/tracks?index=${index}&limit=100`, signal);
      const rows = list(at(json, 'data'));
      tracks.push(...parseTracks(rows));
      total = rows.length > 0 ? (num(at(json, 'total')) ?? 0) : 0;
      onFound?.(tracks, total);
    }
    // Deezer puts the oldest first.
    return tracks.reverse();
  }

  async findListeners(name: string, signal?: AbortSignal): Promise<Listener[]> {
    const json = await this.call(`/search/user?q=${encodeURIComponent(name.trim())}&limit=20`, signal);
    return list(at(json, 'data')).flatMap((user) => {
      const id = str(at(user, 'id'));
      const username = str(at(user, 'name'));
      const picture = str(at(user, 'picture_medium'));
      if (!id || !username) return [];
      // Without a picture there is nothing between the slashes.
      return [{ id, name: username, artworkUrl: picture?.includes('/user//') ? undefined : picture }];
    });
  }

  async getChartPlaylists(signal?: AbortSignal): Promise<CollectionSummary[]> {
    const json = await this.call('/chart/0/playlists?limit=12', signal);
    return parseCollections('playlist', at(json, 'data'));
  }

  parseLink(url: URL): LinkTarget | null {
    if (!/(^|\.)deezer\.com$/.test(url.hostname)) return null;
    const match = url.pathname.match(/\/(track|album|playlist|artist)\/(\d+)/);
    if (!match?.[1] || !match[2]) return null;
    if (match[1] === 'track') return { type: 'track', source: this.id, sourceId: match[2] };
    return {
      type: 'collection',
      ref: { source: this.id, kind: match[1] as CollectionKind, sourceId: match[2] },
    };
  }

  private async getArtistTracks(ref: CollectionRef, signal?: AbortSignal): Promise<Collection> {
    const [artist, top] = await Promise.all([
      this.call(`/artist/${ref.sourceId}`, signal),
      this.call(`/artist/${ref.sourceId}/top?limit=50`, signal),
    ]);
    const tracks = parseTracks(at(top, 'data'));
    return {
      ...ref,
      title: str(at(artist, 'name')) ?? 'Deezer',
      artworkUrl: str(at(artist, 'picture_big')),
      trackCount: tracks.length,
      tracks,
      truncated: false,
    };
  }

  /** Deezer reports failures with HTTP 200 and an `error` object. */
  private async call(path: string, signal?: AbortSignal): Promise<unknown> {
    const json = await getJson(this.id, `${API}${path}`, { signal });
    const error = at(json, 'error');
    if (error && typeof error === 'object') {
      const code = num(at(error, 'code'));
      throw new ProviderError(
        code === 800 ? 'not_found' : 'http',
        this.id,
        str(at(error, 'message')) ?? 'Deezer error',
        code,
      );
    }
    return json;
  }
}

function coverOf(json: unknown): string | undefined {
  return (
    str(at(json, 'cover_big')) ??
    str(at(json, 'picture_big')) ??
    str(at(json, 'album', 'cover_big')) ??
    str(at(json, 'artist', 'picture_big'))
  );
}

function parseTrack(json: unknown, fallback: Partial<Track> = {}): Track | null {
  const id = str(at(json, 'id'));
  const title = str(at(json, 'title'));
  const artist = str(at(json, 'artist', 'name'));
  if (!id || !title || !artist) return null;
  const contributors = list(at(json, 'contributors'))
    .map((item) => str(at(item, 'name')))
    .filter((name): name is string => name !== undefined);
  return {
    id: trackId('deezer', id),
    source: 'deezer',
    sourceId: id,
    title,
    artist: contributors.length > 1 ? contributors.join(', ') : artist,
    album: str(at(json, 'album', 'title')) ?? fallback.album,
    durationMs: (num(at(json, 'duration')) ?? 0) * 1000,
    artworkUrl: str(at(json, 'album', 'cover_big')) ?? fallback.artworkUrl,
    explicit: at(json, 'explicit_lyrics') === true,
  };
}

function parseTracks(json: unknown, fallback?: Partial<Track>): Track[] {
  return list(json)
    .map((item) => parseTrack(item, fallback))
    .filter((track): track is Track => track !== null);
}

function parseCollections(kind: CollectionKind, json: unknown): CollectionSummary[] {
  return list(json).flatMap((item) => {
    const id = str(at(item, 'id'));
    const title = str(at(item, 'title')) ?? str(at(item, 'name'));
    if (!id || !title) return [];
    return [
      {
        source: 'deezer' as const,
        kind,
        sourceId: id,
        title,
        subtitle: str(at(item, 'artist', 'name')) ?? str(at(item, 'user', 'name')),
        artworkUrl: coverOf(item),
        trackCount: num(at(item, 'nb_tracks')),
      },
    ];
  });
}

/** The newest first. */
function parseReleases(json: unknown): Release[] {
  return list(json)
    .flatMap((item): Release[] =>
      parseCollections('album', [item]).map((album) => ({
        ...album,
        type: str(at(item, 'record_type')) === 'single' ? 'single' : 'album',
        date: str(at(item, 'release_date')) ?? '',
      })),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
}
