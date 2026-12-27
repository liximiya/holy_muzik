import { getJson } from '@/lib/http';
import { at, list, num, str } from '@/lib/json';

import { isNamedLike } from './matching';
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
  type LinkTarget,
  type Release,
  type RequestOptions,
  type SimilarArtist,
  type Track,
} from './types';

const API = 'https://api.music.yandex.net';
const RADIO_ARTISTS = 10;
const RADIO_HITS = 4;

/** Metadata only: search, chart, albums and public playlists. */
export class YandexMusicProvider implements IMusicProvider {
  readonly id = 'yandex' as const;
  readonly name = 'Яндекс Музыка';

  async searchTracks(query: string, { limit = 20, signal }: RequestOptions = {}): Promise<Track[]> {
    const json = await this.call(
      `/search/instant/mixed?type=artist,track&page=0&pageSize=${limit}&text=${encodeURIComponent(query)}`,
      signal,
    );
    const rows = list(at(json, 'results'));
    const tracks = parseTracks(rows.map((row) => at(row, 'track')));
    // Somebody typing "макан" wants the songs of MACAN, not the songs called like that.
    const artist = at(rows[0], 'artist');
    const id = str(at(artist, 'id'));
    if (!id || !isNamedLike(query, str(at(artist, 'name')))) return tracks;
    const popular = await this.getHits(id, limit, signal);
    const known = new Set(popular.map((track) => track.id));
    return [...popular, ...tracks.filter((track) => !known.has(track.id))];
  }

  async searchCollections(
    kind: CollectionKind,
    query: string,
    { limit = 12, signal }: RequestOptions = {},
  ): Promise<CollectionSummary[]> {
    if (kind === 'chart') return [];
    if (kind === 'artist') {
      const json = await this.call(
        `/search/instant/mixed?type=artist&page=0&pageSize=${limit}&text=${encodeURIComponent(query)}`,
        signal,
      );
      return list(at(json, 'results')).flatMap((row) => parseArtist(at(row, 'artist')));
    }
    const json = await this.call(`/search?type=${kind}&page=0&text=${encodeURIComponent(query)}`, signal);
    const rows = list(at(json, `${kind}s`, 'results')).slice(0, limit);
    return rows.flatMap((row) => (kind === 'album' ? parseAlbum(row) : parsePlaylist(row)));
  }

  /** Whom the query is about, if it is about an artist: the likeliest answer always comes first. */
  async findArtist(query: string, signal?: AbortSignal): Promise<CollectionSummary | undefined> {
    const json = await this.call(
      `/search/instant/mixed?type=artist,track&page=0&pageSize=5&text=${encodeURIComponent(query)}`,
      signal,
    );
    return parseArtist(at(json, 'results', 0, 'artist'))[0];
  }

  /** Hits of similar artists. Its own list of similar songs is full of people nobody knows. */
  async getRadio(track: Track, signal?: AbortSignal): Promise<Track[]> {
    const artist = str(at(list(await this.call(`/tracks/${track.sourceId}`, signal))[0], 'artists', 0, 'id'));
    if (!artist) return [];
    const similar = await this.getSimilarArtists(artist, signal);
    // The closest ones come first, so they are taken more often, but not always the same.
    const chosen = similar
      .map(({ sourceId: id }, place) => ({ id, luck: Math.random() * (place + 5) }))
      .sort((a, b) => a.luck - b.luck)
      .slice(0, RADIO_ARTISTS);
    const hits = await Promise.all(
      [artist, ...chosen.map(({ id }) => id)].map((id) =>
        this.getHits(id, RADIO_HITS, signal).catch(() => []),
      ),
    );
    // One song of each artist, then another one of each.
    return Array.from({ length: RADIO_HITS }, (_, place) =>
      hits.flatMap((songs) => songs[place] ?? []),
    ).flat();
  }

  async getArtist(sourceId: string, signal?: AbortSignal): Promise<ArtistProfile> {
    const [json, discography] = await Promise.all([
      this.call(`/artists/${sourceId}/brief-info`, signal),
      this.call(`/artists/${sourceId}/direct-albums?page=0&page-size=100&sort-by=year`, signal),
    ]);
    const name = str(at(json, 'artist', 'name'));
    if (!name) throw new ProviderError('not_found', this.id, 'Artist not found');
    return {
      source: this.id,
      sourceId,
      name,
      artworkUrl: cover(at(json, 'artist', 'cover', 'uri')),
      listeners: num(at(json, 'stats', 'lastMonthListeners')),
      tracks: parseTracks(at(json, 'popularTracks')),
      releases: list(at(discography, 'albums')).flatMap(parseRelease),
      appearsOn: list(at(json, 'alsoAlbums')).flatMap(parseRelease),
      playlists: list(at(json, 'playlists')).flatMap(parsePlaylist),
      similar: list(at(json, 'similarArtists')).flatMap(parseArtist),
    };
  }

  /** Whom the country listens to today. */
  async getPopularArtists(signal?: AbortSignal): Promise<CollectionSummary[]> {
    const json = await this.call('/landing3/chart', signal);
    const artists = list(at(json, 'chart', 'tracks')).flatMap((row) =>
      parseArtist(at(at(row, 'track') ?? row, 'artists', 0)),
    );
    return [...new Map(artists.map((artist) => [artist.sourceId, artist])).values()];
  }

  async getSimilarArtists(artistId: string, signal?: AbortSignal): Promise<SimilarArtist[]> {
    const json = await this.call(`/artists/${artistId}/similar`, signal);
    return list(at(json, 'similarArtists')).flatMap((item) =>
      parseArtist(item).map(({ sourceId, title, artworkUrl }) => ({
        source: this.id,
        sourceId,
        name: title,
        genres: list(at(item, 'genres')).flatMap((genre) => str(genre) ?? []),
        artworkUrl,
      })),
    );
  }

  async getHits(artistId: string, limit: number, signal?: AbortSignal): Promise<Track[]> {
    const json = await this.call(`/artists/${artistId}/tracks?page=0&page-size=${limit}`, signal);
    return parseTracks(at(json, 'tracks'));
  }

  async getLatest(artistId: string, limit: number, signal?: AbortSignal): Promise<Release[]> {
    const json = await this.call(
      `/artists/${artistId}/direct-albums?page=0&page-size=${limit}&sort-by=year`,
      signal,
    );
    return list(at(json, 'albums')).flatMap(parseRelease);
  }

  async getTrack(sourceId: string, signal?: AbortSignal): Promise<Track> {
    const track = parseTracks(await this.call(`/tracks/${sourceId}`, signal))[0];
    if (!track) throw new ProviderError('not_found', this.id, 'Track not found');
    return track;
  }

  async getCollection(ref: CollectionRef, signal?: AbortSignal): Promise<Collection> {
    if (ref.kind === 'chart') {
      const json = await this.call('/landing3/chart', signal);
      const chart = at(json, 'chart');
      const tracks = parseTracks(at(chart, 'tracks'));
      return {
        ...ref,
        title: str(at(chart, 'title')) ?? 'Чарт',
        artworkUrl: tracks[0]?.artworkUrl,
        trackCount: tracks.length,
        tracks,
        truncated: false,
      };
    }

    if (ref.kind === 'album') {
      const json = await this.call(`/albums/${ref.sourceId}/with-tracks`, signal);
      const tracks = parseTracks(list(at(json, 'volumes')).flat());
      return {
        ...ref,
        title: str(at(json, 'title')) ?? 'Яндекс Музыка',
        subtitle: names(at(json, 'artists')),
        artworkUrl: cover(at(json, 'coverUri')),
        trackCount: tracks.length,
        tracks,
        truncated: false,
      };
    }

    if (ref.kind === 'artist') {
      const [json, tracks] = await Promise.all([
        this.call(`/artists/${ref.sourceId}/brief-info`, signal),
        this.getHits(ref.sourceId, 200, signal),
      ]);
      return {
        ...ref,
        title: str(at(json, 'artist', 'name')) ?? 'Яндекс Музыка',
        artworkUrl: cover(at(json, 'artist', 'cover', 'uri')),
        trackCount: tracks.length,
        tracks,
        truncated: false,
      };
    }

    // Two kinds of playlist links exist: "user/number" and a single uuid.
    const [owner, number] = ref.sourceId.split('/');
    const json = await this.getPlaylist(
      number ? `/users/${owner}/playlists/${number}` : `/playlist/${ref.sourceId}`,
      signal,
    );
    let tracks = parseTracks(at(json, 'tracks'));
    const rows = list(at(json, 'tracks'));
    if (tracks.length < rows.length) {
      // Long playlists list only ids; full descriptions are requested in batches.
      const ids = rows.map((row) => str(at(row, 'id'))).filter((id): id is string => !!id);
      tracks = await this.getTracks(ids.slice(0, 1000), signal);
    }
    return {
      ...ref,
      title: str(at(json, 'title')) ?? 'Яндекс Музыка',
      subtitle: str(at(json, 'owner', 'name')),
      artworkUrl: playlistCover(json) ?? tracks[0]?.artworkUrl,
      trackCount: num(at(json, 'trackCount')) ?? tracks.length,
      tracks,
      truncated: (num(at(json, 'trackCount')) ?? 0) > tracks.length,
    };
  }

  /** "Мне нравится" is a playlist too, and everybody can open it if the profile is not closed. */
  async getFavourites(profile: string, { onFound, signal }: FavouritesOptions = {}): Promise<Track[]> {
    const login = profile.match(/\/users\/([^/?#]+)/)?.[1];
    const uuid = profile.match(/\/playlists\/([\w.-]{8,})/)?.[1];
    const name = login ?? profile.trim().replace(/@(ya|yandex)\.\w+$/, '');
    if (!uuid && !/^[\w.-]+$/.test(name)) throw new ProviderError('unsupported', this.id, 'Not a profile');
    const json = await this.getPlaylist(uuid ? `/playlist/${uuid}` : `/users/${name}/playlists/3`, signal);
    const rows = list(at(json, 'tracks'));
    const known = parseTracks(rows);
    if (known.length === rows.length) {
      onFound?.(known, rows.length);
      return known;
    }
    const ids = rows.flatMap((row) => str(at(row, 'id')) ?? []);
    return this.getTracks(ids, signal, (found) => onFound?.(found, ids.length));
  }

  /** Playlists put together by the service for a mood, a genre or a decade, the most popular first. */
  async getTagPlaylists(tag: string, signal?: AbortSignal): Promise<CollectionSummary[]> {
    const json = await this.call(
      `/metatags/${encodeURIComponent(tag)}/playlists?offset=0&limit=40&sortBy=popular`,
      signal,
    );
    return list(at(json, 'playlists')).flatMap(parsePlaylist);
  }

  parseLink(url: URL): LinkTarget | null {
    if (!/^music\.yandex\.(ru|com|by|kz|uz)$/.test(url.hostname)) return null;
    const path = url.pathname;
    const track = path.match(/\/track\/(\d+)/)?.[1];
    if (track) return { type: 'track', source: this.id, sourceId: track };

    const collection = (kind: CollectionKind, sourceId: string): LinkTarget => ({
      type: 'collection',
      ref: { source: this.id, kind, sourceId },
    });
    const album = path.match(/\/album\/(\d+)/)?.[1];
    if (album) return collection('album', album);
    const artist = path.match(/\/artist\/(\d+)/)?.[1];
    if (artist) return collection('artist', artist);
    const user = path.match(/\/users\/([^/]+)\/playlists\/(\d+)/);
    if (user?.[1] && user[2]) return collection('playlist', `${user[1]}/${user[2]}`);
    const uuid = path.match(/\/playlists\/([\w.-]{8,})/)?.[1];
    if (uuid) return collection('playlist', uuid);
    if (/\/chart/.test(path)) return collection('chart', 'main');
    return null;
  }

  private async getPlaylist(path: string, signal?: AbortSignal): Promise<unknown> {
    try {
      return await this.call(path, signal);
    } catch (error) {
      // The answer to a login that nobody has, and to a profile that is closed.
      if (error instanceof ProviderError && (error.status === 400 || error.status === 403)) {
        throw new ProviderError('not_found', this.id, error.message, error.status);
      }
      throw error;
    }
  }

  private async getTracks(
    ids: string[],
    signal?: AbortSignal,
    onFound?: (found: readonly Track[]) => void,
  ): Promise<Track[]> {
    const tracks: Track[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100).join(',');
      tracks.push(...parseTracks(await this.call(`/tracks?track-ids=${batch}`, signal)));
      onFound?.(tracks);
    }
    return tracks;
  }

  private async call(path: string, signal?: AbortSignal): Promise<unknown> {
    const json = await getJson(this.id, `${API}${path}`, {
      signal,
      headers: { 'Accept-Language': 'ru' },
    });
    return at(json, 'result');
  }
}

function cover(uri: unknown): string | undefined {
  const value = str(uri);
  return value ? `https://${value.replace(/^https?:\/\//, '')}` : undefined;
}

function playlistCover(json: unknown): string | undefined {
  return (
    cover(at(json, 'cover', 'uri')) ?? cover(at(json, 'cover', 'itemsUri', 0)) ?? cover(at(json, 'ogImage'))
  );
}

function names(artists: unknown): string | undefined {
  const all = list(artists)
    .map((artist) => str(at(artist, 'name')))
    .filter((name): name is string => name !== undefined);
  return all.length > 0 ? all.join(', ') : undefined;
}

function parseTracks(json: unknown): Track[] {
  return list(json).flatMap((row) => {
    const item = at(row, 'track') ?? row;
    const id = str(at(item, 'realId')) ?? str(at(item, 'id'));
    const title = str(at(item, 'title'));
    const artist = names(at(item, 'artists'));
    if (!id || !title || !artist) return [];
    const version = str(at(item, 'version'));
    return [
      {
        id: trackId('yandex', id),
        source: 'yandex' as const,
        sourceId: id,
        title: version ? `${title} (${version})` : title,
        artist,
        album: str(at(item, 'albums', 0, 'title')),
        durationMs: num(at(item, 'durationMs')) ?? 0,
        artworkUrl: cover(at(item, 'coverUri')),
        explicit: at(item, 'contentWarning') === 'explicit',
      },
    ];
  });
}

function parseAlbum(json: unknown): CollectionSummary[] {
  const id = str(at(json, 'id'));
  const title = str(at(json, 'title'));
  if (!id || !title) return [];
  return [
    {
      source: 'yandex',
      kind: 'album',
      sourceId: id,
      title,
      subtitle: names(at(json, 'artists')),
      artworkUrl: cover(at(json, 'coverUri')),
      trackCount: num(at(json, 'trackCount')),
    },
  ];
}

function parseRelease(json: unknown): Release[] {
  return parseAlbum(json).map((album) => ({
    ...album,
    type: str(at(json, 'type')) === 'single' ? ('single' as const) : ('album' as const),
    date: str(at(json, 'releaseDate'))?.slice(0, 10) ?? str(at(json, 'year')) ?? '',
  }));
}

function parseArtist(json: unknown): CollectionSummary[] {
  const id = str(at(json, 'id'));
  const name = str(at(json, 'name'));
  if (!id || !name) return [];
  return [
    {
      source: 'yandex',
      kind: 'artist',
      sourceId: id,
      title: name,
      artworkUrl: cover(at(json, 'cover', 'uri')),
      trackCount: num(at(json, 'counts', 'tracks')),
    },
  ];
}

function parsePlaylist(json: unknown): CollectionSummary[] {
  // On the page of an artist there is only the number of the owner.
  const owner = str(at(json, 'owner', 'login')) ?? str(at(json, 'owner', 'uid')) ?? str(at(json, 'uid'));
  const kind = str(at(json, 'kind'));
  const title = str(at(json, 'title'));
  if (!owner || !kind || !title) return [];
  return [
    {
      source: 'yandex',
      kind: 'playlist',
      sourceId: `${owner}/${kind}`,
      title,
      subtitle: str(at(json, 'owner', 'name')),
      artworkUrl: playlistCover(json),
      trackCount: num(at(json, 'trackCount')),
    },
  ];
}
