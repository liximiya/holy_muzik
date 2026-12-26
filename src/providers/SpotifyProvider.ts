import { DESKTOP_USER_AGENT, getJson, getText } from '@/lib/http';
import { at, list, num, str } from '@/lib/json';

import {
  ProviderError,
  trackId,
  type Collection,
  type CollectionKind,
  type CollectionRef,
  type IMusicProvider,
  type LinkTarget,
  type Track,
} from './types';

/** Spotify's own embed widget shows no more than this many tracks. */
const EMBED_LIMIT = 100;

/**
 * Links only. Spotify has no search without an account, but every public track,
 * album and playlist has an embed page with its list of songs.
 */
export class SpotifyProvider implements IMusicProvider {
  readonly id = 'spotify' as const;
  readonly name = 'Spotify';

  async searchTracks(): Promise<Track[]> {
    return [];
  }

  async getTrack(sourceId: string, signal?: AbortSignal): Promise<Track> {
    const entity = await this.embed(`track/${sourceId}`, signal);
    const title = str(at(entity, 'name'));
    const artist = list(at(entity, 'artists'))
      .map((item) => str(at(item, 'name')))
      .filter((name): name is string => name !== undefined)
      .join(', ');
    if (!title || !artist) throw new ProviderError('parse', this.id, 'Track page has changed');
    return {
      id: trackId(this.id, sourceId),
      source: this.id,
      sourceId,
      title,
      artist,
      durationMs: num(at(entity, 'duration')) ?? 0,
      artworkUrl: coverOf(entity),
      explicit: at(entity, 'isExplicit') === true,
    };
  }

  /** Lists of songs come without covers, but the public link preview of each song has one. */
  async getArtwork(track: Track, signal?: AbortSignal): Promise<string | undefined> {
    const page = encodeURIComponent(`https://open.spotify.com/track/${track.sourceId}`);
    const preview = await getJson(this.id, `https://open.spotify.com/oembed?url=${page}`, {
      signal,
      timeoutMs: 5000,
    });
    return str(at(preview, 'thumbnail_url'));
  }

  async getCollection(ref: CollectionRef, signal?: AbortSignal): Promise<Collection> {
    const entity = await this.embed(`${ref.kind}/${ref.sourceId}`, signal);
    const cover = coverOf(entity);
    // Only an album cover is right for each of its tracks.
    const trackCover = ref.kind === 'album' ? cover : undefined;
    const title = str(at(entity, 'name')) ?? str(at(entity, 'title')) ?? 'Spotify';
    const tracks = list(at(entity, 'trackList')).flatMap((row): Track[] => {
      const id = str(at(row, 'uri'))?.match(/^spotify:track:(\w+)$/)?.[1];
      const name = str(at(row, 'title'));
      const artist = str(at(row, 'subtitle'))?.replace(/\u00a0/g, ' ');
      if (!id || !name || !artist) return [];
      return [
        {
          id: trackId(this.id, id),
          source: this.id,
          sourceId: id,
          title: name,
          artist,
          album: ref.kind === 'album' ? title : undefined,
          durationMs: num(at(row, 'duration')) ?? 0,
          artworkUrl: trackCover,
          explicit: at(row, 'isExplicit') === true,
        },
      ];
    });
    if (tracks.length === 0) {
      throw new ProviderError('not_found', this.id, 'Nothing found by this link');
    }
    return {
      ...ref,
      title,
      subtitle: ref.kind === 'artist' ? undefined : str(at(entity, 'subtitle')),
      artworkUrl: cover,
      trackCount: tracks.length,
      tracks,
      truncated: ref.kind === 'playlist' && tracks.length >= EMBED_LIMIT,
    };
  }

  parseLink(url: URL): LinkTarget | null {
    if (url.hostname !== 'open.spotify.com') return null;
    const match = url.pathname.match(/\/(track|album|playlist|artist)\/(\w+)/);
    if (!match?.[1] || !match[2]) return null;
    if (match[1] === 'track') return { type: 'track', source: this.id, sourceId: match[2] };
    return {
      type: 'collection',
      ref: { source: this.id, kind: match[1] as CollectionKind, sourceId: match[2] },
    };
  }

  private async embed(path: string, signal?: AbortSignal): Promise<unknown> {
    const html = await getText(this.id, `https://open.spotify.com/embed/${path}`, {
      signal,
      headers: { 'User-Agent': DESKTOP_USER_AGENT },
    });
    const script = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
    const props = script ? at(JSON.parse(script) as unknown, 'props', 'pageProps') : undefined;
    const entity = at(props, 'state', 'data', 'entity');
    if (!entity) {
      const missing = num(at(props, 'status')) === 404;
      throw new ProviderError(
        missing ? 'not_found' : 'parse',
        this.id,
        missing ? 'Private or deleted' : 'Embed page has changed',
      );
    }
    return entity;
  }
}

function coverOf(entity: unknown): string | undefined {
  const images = [...list(at(entity, 'visualIdentity', 'image')), ...list(at(entity, 'coverArt', 'sources'))];
  const sized = images
    .map((image) => ({
      url: str(at(image, 'url')),
      width: num(at(image, 'maxWidth')) ?? num(at(image, 'width')) ?? 0,
    }))
    .sort((a, b) => b.width - a.width);
  return sized[0]?.url;
}
