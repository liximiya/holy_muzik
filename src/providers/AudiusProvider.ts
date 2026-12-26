import { getJson } from '@/lib/http';
import { at, list, num, str } from '@/lib/json';

import {
  ProviderError,
  trackId,
  type AudioStream,
  type Collection,
  type CollectionRef,
  type IMusicProvider,
  type LinkTarget,
  type Quality,
  type RequestOptions,
  type Track,
} from './types';

const API = 'https://api.audius.co/v1';
const APP = 'app_name=holy_muzik';

/** Open music platform with an official public API: artists upload and share for free. */
export class AudiusProvider implements IMusicProvider {
  readonly id = 'audius' as const;
  readonly name = 'Audius';

  async searchTracks(query: string, { limit = 15, signal }: RequestOptions = {}): Promise<Track[]> {
    const json = await getJson(
      this.id,
      `${API}/tracks/search?query=${encodeURIComponent(query)}&limit=${limit}&${APP}`,
      { signal },
    );
    return parseTracks(at(json, 'data')).slice(0, limit);
  }

  async *getStreams(track: Track, _quality: Quality): AsyncGenerator<AudioStream, void, void> {
    yield {
      url: `${API}/tracks/${track.sourceId}/stream?${APP}`,
      kind: 'progressive',
      mimeType: 'audio/mpeg',
      formatKey: 'mp3',
      bitrate: 320_000,
    };
  }

  async getTrack(sourceId: string, signal?: AbortSignal): Promise<Track> {
    const json = await getJson(this.id, `${API}/tracks/${sourceId}?${APP}`, { signal });
    const track = parseTracks([at(json, 'data')])[0];
    if (!track) throw new ProviderError('not_found', this.id, 'Track not found');
    return track;
  }

  async getCollection(ref: CollectionRef, signal?: AbortSignal): Promise<Collection> {
    const [info, tracks] = await Promise.all([
      getJson(this.id, `${API}/playlists/${ref.sourceId}?${APP}`, { signal }),
      getJson(this.id, `${API}/playlists/${ref.sourceId}/tracks?${APP}`, { signal }),
    ]);
    const parsed = parseTracks(at(tracks, 'data'));
    return {
      ...ref,
      title: str(at(info, 'data', 0, 'playlist_name')) ?? 'Audius',
      subtitle: str(at(info, 'data', 0, 'user', 'name')),
      artworkUrl: str(at(info, 'data', 0, 'artwork', '480x480')) ?? parsed[0]?.artworkUrl,
      trackCount: parsed.length,
      tracks: parsed,
      truncated: false,
    };
  }

  /** Links are readable names; ids come from the resolve endpoint, see `services/import`. */
  parseLink(url: URL): LinkTarget | null {
    if (url.hostname !== 'audius.co') return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const path = parts.join('/');
    return parts.includes('playlist') || parts.includes('album')
      ? { type: 'collection', ref: { source: this.id, kind: 'playlist', sourceId: `@${path}` } }
      : { type: 'track', source: this.id, sourceId: `@${path}` };
  }

  /** Turns a link path from `parseLink` into a real id. */
  async resolvePath(path: string, signal?: AbortSignal): Promise<string> {
    const link = encodeURIComponent(`https://audius.co/${path.replace(/^@/, '')}`);
    const json = await getJson(this.id, `${API}/resolve?url=${link}&${APP}`, { signal });
    const id = str(at(json, 'data', 'id')) ?? str(at(json, 'data', 0, 'id'));
    if (!id) throw new ProviderError('not_found', this.id, 'Nothing found by this link');
    return id;
  }
}

function parseTracks(json: unknown): Track[] {
  return list(json).flatMap((item) => {
    const id = str(at(item, 'id'));
    const title = str(at(item, 'title'));
    const artist = str(at(item, 'user', 'name'));
    if (!id || !title || !artist || at(item, 'is_streamable') === false) return [];
    return [
      {
        id: trackId('audius', id),
        source: 'audius' as const,
        sourceId: id,
        title,
        artist,
        durationMs: (num(at(item, 'duration')) ?? 0) * 1000,
        artworkUrl: str(at(item, 'artwork', '480x480')) ?? str(at(item, 'artwork', '150x150')),
        plays: num(at(item, 'play_count')),
      },
    ];
  });
}
