import { DESKTOP_USER_AGENT, getJson, getText } from '@/lib/http';
import { at, findFirst, list, num, str } from '@/lib/json';

import {
  ProviderError,
  trackId,
  type Collection,
  type CollectionRef,
  type IMusicProvider,
  type LinkTarget,
  type RequestOptions,
  type Track,
} from './types';

const ITUNES = 'https://itunes.apple.com';

/** Metadata only: the public iTunes Search API plus public playlist pages. */
export class AppleMusicProvider implements IMusicProvider {
  readonly id = 'apple' as const;
  readonly name = 'Apple Music';

  async searchTracks(query: string, { limit = 20, signal }: RequestOptions = {}): Promise<Track[]> {
    const json = await getJson(
      this.id,
      `${ITUNES}/search?term=${encodeURIComponent(query)}&entity=song&limit=${limit}`,
      { signal },
    );
    return parseItunes(at(json, 'results'));
  }

  async getTrack(sourceId: string, signal?: AbortSignal): Promise<Track> {
    const json = await getJson(this.id, `${ITUNES}/lookup?id=${sourceId}`, { signal });
    const track = parseItunes(at(json, 'results'))[0];
    if (!track) throw new ProviderError('not_found', this.id, 'Track not found');
    return track;
  }

  async getCollection(ref: CollectionRef, signal?: AbortSignal): Promise<Collection> {
    if (ref.kind === 'playlist') return this.getPlaylist(ref, signal);

    // For an artist the same call returns their most popular songs.
    const limit = ref.kind === 'artist' ? 50 : 200;
    const json = await getJson(this.id, `${ITUNES}/lookup?id=${ref.sourceId}&entity=song&limit=${limit}`, {
      signal,
    });
    const results = list(at(json, 'results'));
    const head = results[0];
    const tracks = parseItunes(results);
    if (!head || tracks.length === 0) {
      throw new ProviderError('not_found', this.id, 'Nothing found by this link');
    }
    return {
      ...ref,
      title:
        (ref.kind === 'artist' ? str(at(head, 'artistName')) : str(at(head, 'collectionName'))) ??
        'Apple Music',
      subtitle: ref.kind === 'album' ? str(at(head, 'artistName')) : undefined,
      artworkUrl: str(at(head, 'artworkUrl100')) ?? tracks[0]?.artworkUrl,
      trackCount: tracks.length,
      tracks,
      truncated: false,
    };
  }

  parseLink(url: URL): LinkTarget | null {
    if (/^(www\.)?shazam\.com$/.test(url.hostname)) {
      // Shazam numbers songs the same way.
      const sourceId = url.pathname.match(/\/song\/(\d+)/)?.[1];
      return sourceId ? { type: 'track', source: this.id, sourceId } : null;
    }
    if (!/^(music|itunes)\.apple\.com$/.test(url.hostname)) return null;
    const song = url.searchParams.get('i');
    if (song && /^\d+$/.test(song)) return { type: 'track', source: this.id, sourceId: song };

    const parts = url.pathname.split('/').filter(Boolean);
    const kindIndex = parts.findIndex((part) => ['album', 'playlist', 'artist', 'song'].includes(part));
    const kind = parts[kindIndex];
    const last = parts[parts.length - 1]?.replace(/^id/, '');
    if (!kind || !last) return null;
    if (kind === 'song') {
      return /^\d+$/.test(last) ? { type: 'track', source: this.id, sourceId: last } : null;
    }
    if (kind === 'playlist') {
      // The storefront ("us", "ru") matters: playlists differ between countries.
      const country = /^[a-z]{2}$/.test(parts[0] ?? '') ? parts[0] : 'us';
      return last.startsWith('pl.')
        ? {
            type: 'collection',
            ref: { source: this.id, kind: 'playlist', sourceId: `${country}/${last}` },
          }
        : null;
    }
    return /^\d+$/.test(last)
      ? {
          type: 'collection',
          ref: { source: this.id, kind: kind === 'album' ? 'album' : 'artist', sourceId: last },
        }
      : null;
  }

  /** Playlists have no public API, but the web page carries the list as JSON. */
  private async getPlaylist(ref: CollectionRef, signal?: AbortSignal): Promise<Collection> {
    const [country = 'us', id = ''] = ref.sourceId.split('/');
    const html = await getText(this.id, `https://music.apple.com/${country}/playlist/-/${id}`, {
      signal,
      headers: { 'User-Agent': DESKTOP_USER_AGENT },
    });
    const script = html.match(/<script[^>]*id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/)?.[1];
    if (!script) throw new ProviderError('parse', this.id, 'Playlist page has changed');

    const sections = list(findFirst(JSON.parse(script) as unknown, 'sections'));
    const header = sections.find((section) => at(section, 'itemKind') === 'containerDetailHeaderLockup');
    const rows = sections
      .filter((section) => at(section, 'itemKind') === 'trackLockup')
      .flatMap((section) => list(at(section, 'items')));
    const tracks = rows.flatMap((row) => parsePageRow(row) ?? []);
    if (tracks.length === 0) {
      throw new ProviderError('not_found', this.id, 'Playlist is empty or private');
    }

    const total = num(at(header, 'items', 0, 'trackCount'));
    return {
      ...ref,
      title: str(at(header, 'items', 0, 'title')) ?? 'Apple Music',
      subtitle: str(at(header, 'items', 0, 'subtitleLinks', 0, 'title')),
      artworkUrl: artwork(at(header, 'items', 0, 'artwork')) ?? tracks[0]?.artworkUrl,
      trackCount: total ?? tracks.length,
      tracks,
      truncated: total !== undefined && total > tracks.length,
    };
  }
}

function artwork(value: unknown): string | undefined {
  return str(at(value, 'dictionary', 'url')) ?? str(at(value, 'url'));
}

function parsePageRow(row: unknown): Track | null {
  const id =
    str(at(row, 'contentDescriptor', 'identifiers', 'storeAdamID')) ??
    str(at(row, 'id'))?.match(/(\d{6,})/)?.[1];
  const title = str(at(row, 'title'));
  const artist = str(at(row, 'artistName'));
  if (!id || !title || !artist) return null;
  return {
    id: trackId('apple', id),
    source: 'apple',
    sourceId: id,
    title,
    artist,
    album: str(at(row, 'tertiaryLinks', 0, 'title')),
    durationMs: num(at(row, 'duration')) ?? 0,
    artworkUrl: artwork(at(row, 'artwork')),
    explicit: at(row, 'showExplicitBadge') === true,
  };
}

function parseItunes(json: unknown): Track[] {
  return list(json).flatMap((item) => {
    const id = str(at(item, 'trackId'));
    const title = str(at(item, 'trackName'));
    const artist = str(at(item, 'artistName'));
    if (at(item, 'wrapperType') !== 'track' || !id || !title || !artist) return [];
    return [
      {
        id: trackId('apple', id),
        source: 'apple' as const,
        sourceId: id,
        title,
        artist,
        album: str(at(item, 'collectionName')),
        durationMs: num(at(item, 'trackTimeMillis')) ?? 0,
        artworkUrl: str(at(item, 'artworkUrl100')),
        explicit: at(item, 'trackExplicitness') === 'explicit',
      },
    ];
  });
}
