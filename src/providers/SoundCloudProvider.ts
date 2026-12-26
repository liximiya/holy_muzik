import { cache } from '@/lib/cache';
import { DESKTOP_USER_AGENT, getJson, getText, MOBILE_USER_AGENT } from '@/lib/http';
import { at, list, num, str } from '@/lib/json';

import { tidyTitle, withoutOwnName } from './matching';
import {
  ProviderError,
  trackId,
  type AudioStream,
  type Collection,
  type CollectionKind,
  type CollectionRef,
  type CollectionSummary,
  type FavouritesOptions,
  type IMusicProvider,
  type Listener,
  type LinkTarget,
  type Quality,
  type RequestOptions,
  type Track,
} from './types';

const API = 'https://api-v2.soundcloud.com';
const CLIENT_ID_TTL_MS = 3 * 24 * 60 * 60 * 1000;

/** Presets from best to worst for each quality setting. */
const PRESETS: Record<Quality, RegExp[]> = {
  high: [/^aac_160k$/, /^mp3/, /^aac_96k$/, /^abr/],
  low: [/^aac_96k$/, /^mp3/, /^aac_160k$/, /^abr/],
};

export class SoundCloudProvider implements IMusicProvider {
  readonly id = 'soundcloud' as const;
  readonly name = 'SoundCloud';

  private pendingClientId: Promise<string> | null = null;

  async searchTracks(query: string, { limit = 20, signal }: RequestOptions = {}): Promise<Track[]> {
    const json = await this.call('/search/tracks', { q: query, limit: String(limit) }, signal);
    return parseTracks(at(json, 'collection'));
  }

  async searchCollections(
    kind: CollectionKind,
    query: string,
    { limit = 12, signal }: RequestOptions = {},
  ): Promise<CollectionSummary[]> {
    if (kind !== 'playlist') return [];
    const json = await this.call(
      '/search/playlists_without_albums',
      { q: query, limit: String(limit) },
      signal,
    );
    return list(at(json, 'collection')).flatMap((item) => summaryOf(item) ?? []);
  }

  async *getStreams(
    track: Track,
    quality: Quality,
    signal?: AbortSignal,
  ): AsyncGenerator<AudioStream, void, void> {
    const json = await this.call(`/tracks/${track.sourceId}`, {}, signal);
    const authorization = str(at(json, 'track_authorization'));
    const transcodings = list(at(json, 'media', 'transcodings')).flatMap((item) => {
      const url = str(at(item, 'url'));
      const preset = str(at(item, 'preset')) ?? '';
      const protocol = str(at(item, 'format', 'protocol'));
      const mimeType = str(at(item, 'format', 'mime_type')) ?? '';
      // Encrypted variants are DRM; "snipped" ones are 30-second previews.
      if (!url || at(item, 'snipped') === true) return [];
      if (protocol !== 'progressive' && protocol !== 'hls') return [];
      const rank = PRESETS[quality].findIndex((pattern) => pattern.test(preset));
      return [{ url, preset, protocol, mimeType, rank: rank === -1 ? 9 : rank }];
    });
    // Same preset: a single file is simpler to cache than a playlist.
    transcodings.sort(
      (a, b) => a.rank - b.rank || Number(a.protocol === 'hls') - Number(b.protocol === 'hls'),
    );
    for (const item of transcodings) {
      const signed = await this.call(
        item.url,
        authorization ? { track_authorization: authorization } : {},
        signal,
      );
      const url = str(at(signed, 'url'));
      if (!url) continue;
      yield {
        url,
        kind: item.protocol === 'hls' ? 'hls' : 'progressive',
        mimeType:
          item.protocol === 'hls' ? 'application/x-mpegURL' : (item.mimeType.split(';')[0] ?? 'audio/mpeg'),
        formatKey: `sc-${item.protocol}-${item.preset}`,
        bitrate: (num(item.preset.match(/_(\d+)k$/)?.[1]) ?? 128) * 1000,
      };
    }
    throw new ProviderError('unavailable', this.id, 'Track is not available for streaming');
  }

  async getRadio(track: Track, signal?: AbortSignal): Promise<Track[]> {
    const json = await this.call(`/tracks/${track.sourceId}/related`, { limit: '30' }, signal);
    return parseTracks(at(json, 'collection')).filter((item) => item.id !== track.id);
  }

  async getTrack(sourceId: string, signal?: AbortSignal): Promise<Track> {
    const json = sourceId.startsWith('@')
      ? await this.resolve(sourceId, signal)
      : await this.call(`/tracks/${sourceId}`, {}, signal);
    const track = parseTracks([json])[0];
    if (!track) throw new ProviderError('not_found', this.id, 'Track not found');
    return track;
  }

  async getCollection(ref: CollectionRef, signal?: AbortSignal): Promise<Collection> {
    let json = ref.sourceId.startsWith('@')
      ? await this.resolve(ref.sourceId, signal)
      : await this.call(`/playlists/${ref.sourceId}`, {}, signal);

    if (at(json, 'kind') === 'user') {
      const user = str(at(json, 'id'));
      const uploads = await this.call(`/users/${user}/tracks`, { limit: '100' }, signal);
      json = { ...(json as object), title: at(json, 'username'), tracks: at(uploads, 'collection') };
    }
    const tracks = await this.complete(list(at(json, 'tracks')), signal);
    if (tracks.length === 0) {
      throw new ProviderError('not_found', this.id, 'Playlist is empty or private');
    }
    return {
      ...ref,
      title: str(at(json, 'title')) ?? 'SoundCloud',
      subtitle: str(at(json, 'user', 'username')),
      artworkUrl: coverOf(json) ?? tracks[0]?.artworkUrl,
      trackCount: num(at(json, 'track_count')) ?? tracks.length,
      tracks,
      truncated: false,
    };
  }

  async getFavourites(profile: string, { onFound, signal }: FavouritesOptions = {}): Promise<Track[]> {
    const name = profile.match(/soundcloud\.com\/([\w-]+)/)?.[1] ?? profile.trim().replace(/^@/, '');
    if (!/^[\w-]+$/.test(name)) throw new ProviderError('unsupported', this.id, 'Not a profile');
    const user = await this.resolve(`@${name}`, signal);
    const id = str(at(user, 'id'));
    if (!id || at(user, 'kind') !== 'user') throw new ProviderError('not_found', this.id, 'No such user');
    const total = num(at(user, 'likes_count')) ?? 0;
    const tracks: Track[] = [];
    let page: string | undefined = `/users/${id}/track_likes`;
    while (page) {
      const json: unknown = await this.call(page, { limit: '200', linked_partitioning: '1' }, signal);
      // Songs that SoundCloud would not play here are wanted too: their sound is somewhere else.
      const rows = list(at(json, 'collection')).map((row) => at(row, 'track'));
      tracks.push(...parseTracks(rows, true));
      onFound?.(tracks, total);
      page = rows.length > 0 ? str(at(json, 'next_href')) : undefined;
    }
    return tracks;
  }

  async findListeners(name: string, signal?: AbortSignal): Promise<Listener[]> {
    const wanted = name.trim().replace(/^@/, '');
    const [exact, json] = await Promise.all([
      /^[\w-]+$/.test(wanted) ? this.resolve(`@${wanted}`, signal).catch(() => null) : null,
      this.call('/search/users', { q: wanted, limit: '30' }, signal),
    ]);
    const found = new Map<string, Listener>();
    for (const user of [exact, ...list(at(json, 'collection'))]) {
      const id = str(at(user, 'permalink'));
      const username = str(at(user, 'username'));
      const likes = num(at(user, 'likes_count')) ?? 0;
      // The famous come first, and most of them have no likes.
      if (!id || !username || likes === 0 || found.has(id)) continue;
      const artworkUrl = coverOf({ artwork_url: at(user, 'avatar_url') });
      found.set(id, {
        id,
        name: username,
        address: `@${id}`,
        artworkUrl: artworkUrl?.includes('default_avatar') ? undefined : artworkUrl,
        likes,
      });
    }
    const isSame = (user: Listener) =>
      [user.id, user.name].some((own) => own.toLowerCase() === wanted.toLowerCase());
    return [...found.values()].sort((a, b) => Number(isSame(b)) - Number(isSame(a)));
  }

  /** Links contain readable names; "@path" is resolved to an id on first use. */
  parseLink(url: URL): LinkTarget | null {
    if (!/^((www|m)\.)?soundcloud\.com$/.test(url.hostname)) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    const reserved = ['discover', 'search', 'you', 'charts', 'stream', 'upload', 'pages'];
    if (parts.length === 0 || reserved.includes(parts[0] ?? '')) return null;
    const path = `@${parts.join('/')}`;
    if (parts.length === 2 && !['tracks', 'albums', 'sets', 'likes'].includes(parts[1] ?? '')) {
      return { type: 'track', source: this.id, sourceId: path };
    }
    const kind = parts[1] === 'sets' ? 'playlist' : 'artist';
    const target = kind === 'artist' ? `@${parts[0]}` : path;
    return { type: 'collection', ref: { source: this.id, kind, sourceId: target } };
  }

  private resolve(path: string, signal?: AbortSignal): Promise<unknown> {
    return this.call('/resolve', { url: `https://soundcloud.com/${path.slice(1)}` }, signal);
  }

  /** Playlists describe only the first few tracks; the rest come as bare ids. */
  private async complete(rows: unknown[], signal?: AbortSignal): Promise<Track[]> {
    const missing = rows
      .filter((row) => str(at(row, 'title')) === undefined)
      .map((row) => str(at(row, 'id')))
      .filter((id): id is string => id !== undefined);
    const full = new Map<string, unknown>();
    for (let i = 0; i < missing.length; i += 50) {
      const batch = await this.call('/tracks', { ids: missing.slice(i, i + 50).join(',') }, signal);
      for (const item of list(batch)) full.set(str(at(item, 'id')) ?? '', item);
    }
    return parseTracks(rows.map((row) => full.get(str(at(row, 'id')) ?? '') ?? row));
  }

  private async call(
    pathOrUrl: string,
    params: Record<string, string>,
    signal?: AbortSignal,
    retried = false,
  ): Promise<unknown> {
    const clientId = await this.clientId();
    const url = new URL(pathOrUrl.startsWith('http') ? pathOrUrl : `${API}${pathOrUrl}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    url.searchParams.set('client_id', clientId);
    try {
      return await getJson(this.id, url.toString(), {
        signal,
        headers: { 'User-Agent': DESKTOP_USER_AGENT },
      });
    } catch (error) {
      const expired = error instanceof ProviderError && (error.status === 401 || error.status === 403);
      if (!expired || retried) throw error;
      cache.remove('soundcloud.client');
      return this.call(pathOrUrl, params, signal, true);
    }
  }

  /**
   * The public id every visitor of soundcloud.com receives with the page. It is
   * read once and kept for a few days; an expired one is replaced automatically.
   */
  private clientId(): Promise<string> {
    const saved = cache.get('soundcloud.client');
    if (saved) return Promise.resolve(saved);
    this.pendingClientId ??= this.fetchClientId().finally(() => {
      this.pendingClientId = null;
    });
    return this.pendingClientId;
  }

  private async fetchClientId(): Promise<string> {
    const pages: [string, string, RegExp][] = [
      ['https://m.soundcloud.com/', MOBILE_USER_AGENT, /"clientId":"(\w{32})"/],
      ['https://soundcloud.com/discover', DESKTOP_USER_AGENT, /"apiClient","data":\{"id":"(\w{32})"/],
    ];
    for (const [url, agent, pattern] of pages) {
      const html = await getText(this.id, url, { headers: { 'User-Agent': agent } }).catch(() => '');
      const id = html.match(pattern)?.[1];
      if (id) {
        cache.set('soundcloud.client', id, CLIENT_ID_TTL_MS);
        return id;
      }
    }
    throw new ProviderError('parse', this.id, 'SoundCloud pages have changed');
  }
}

function coverOf(json: unknown): string | undefined {
  return str(at(json, 'artwork_url')) ?? str(at(json, 'user', 'avatar_url'));
}

function summaryOf(json: unknown): CollectionSummary | null {
  const id = str(at(json, 'id'));
  const title = str(at(json, 'title'));
  if (!id || !title) return null;
  return {
    source: 'soundcloud',
    kind: 'playlist',
    sourceId: id,
    title,
    subtitle: str(at(json, 'user', 'username')),
    artworkUrl: coverOf(json) ?? str(at(json, 'tracks', 0, 'artwork_url')),
    trackCount: num(at(json, 'track_count')),
  };
}

function parseTracks(json: unknown, hasSilent = false): Track[] {
  return list(json).flatMap((item) => {
    const id = str(at(item, 'id'));
    const title = str(at(item, 'title'));
    const uploader = str(at(item, 'user', 'username'));
    const policy = at(item, 'policy');
    if (!id || !title || !uploader) return [];
    // SNIP = only a preview without a subscription, BLOCK = not in this country.
    if (!hasSilent && (policy === 'SNIP' || policy === 'BLOCK')) return [];
    return [
      {
        id: trackId('soundcloud', id),
        source: 'soundcloud' as const,
        sourceId: id,
        ...withoutOwnName(tidyTitle(title), str(at(item, 'publisher_metadata', 'artist')) ?? uploader),
        album: str(at(item, 'publisher_metadata', 'album_title')),
        durationMs: num(at(item, 'full_duration')) ?? num(at(item, 'duration')) ?? 0,
        artworkUrl: coverOf(item),
        explicit: at(item, 'publisher_metadata', 'explicit') === true,
        plays: num(at(item, 'playback_count')),
      },
    ];
  });
}
