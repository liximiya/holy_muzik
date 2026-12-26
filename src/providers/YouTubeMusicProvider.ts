import { cache } from '@/lib/cache';
import { getText, isAbortError, postJson } from '@/lib/http';
import { at, findAll, findFirst, list, num, str } from '@/lib/json';

import { rankByQuery, sortOut, tidyTitle } from './matching';
import {
  ProviderError,
  trackId,
  type AudioStream,
  type Collection,
  type CollectionKind,
  type CollectionRef,
  type CollectionSummary,
  type IMusicProvider,
  type LinkTarget,
  type Quality,
  type RequestOptions,
  type SongWords,
  type Track,
} from './types';
import { MUSIC_PHONE, MUSIC_WEB, YOUTUBE_CLIENTS, type YouTubeClient } from './youtube/clients';
import { parseCollectionRows, parseHeader, parseQueueRow, parseRows, parseWords } from './youtube/parse';

const MUSIC_API = 'https://music.youtube.com/youtubei/v1';
const PLAYER_API = 'https://www.youtube.com/youtubei/v1/player';

/** Filters of the search page, as the web client sends them. */
const FILTER = {
  songs: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D',
  videos: 'EgWKAQIQAWoKEAkQChAFEAMQBA%3D%3D',
  albums: 'EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D',
  playlists: 'EgeKAQQoAEABagoQAxAEEAkQChAF',
};

/**
 * Field masks: the server sends only what is read below. A search answer shrinks
 * from 200 KB to 50 KB, which a slow phone would otherwise download and parse.
 */
const ROW = 'playlistItemData,flexColumns,fixedColumns,thumbnail,badges,navigationEndpoint';
const MASK = {
  search: `responseContext.visitorData,contents.tabbedSearchResultsRenderer.tabs.tabRenderer.content.sectionListRenderer.contents.musicShelfRenderer.contents.musicResponsiveListItemRenderer(${ROW})`,
  player:
    'playabilityStatus(status,reason),streamingData(hlsManifestUrl,adaptiveFormats(itag,url,mimeType,bitrate,contentLength,loudnessDb)),videoDetails(videoId,title,author,lengthSeconds,thumbnail)',
  radio:
    'contents.singleColumnMusicWatchNextResultsRenderer.tabbedRenderer.watchNextTabbedResultsRenderer.tabs.tabRenderer.content.musicQueueRenderer.content.playlistPanelRenderer.contents.playlistPanelVideoRenderer(videoId,title,longBylineText,lengthText,thumbnail,badges)',
  tabs: 'contents.singleColumnMusicWatchNextResultsRenderer.tabbedRenderer.watchNextTabbedResultsRenderer.tabs.tabRenderer(unselectable,endpoint.browseEndpoint.browseId)',
  words:
    'contents(elementRenderer.newElement.type.componentType.model.timedLyricsModel.lyricsData.timedLyricsData(lyricLine,cueRange(startTimeMilliseconds,endTimeMilliseconds)),sectionListRenderer.contents.musicDescriptionShelfRenderer.description)',
};

const VISITOR_TTL_MS = 12 * 60 * 60 * 1000;

export class YouTubeMusicProvider implements IMusicProvider {
  readonly id = 'youtube' as const;
  readonly name = 'YouTube Music';

  constructor(private readonly clients: YouTubeClient[] = YOUTUBE_CLIENTS) {}

  async searchTracks(query: string, { limit = 20, signal }: RequestOptions = {}): Promise<Track[]> {
    const songs = parseRows(await this.search(query, FILTER.songs, signal));
    // Rare and fan-made recordings exist only as videos.
    if (sortOut(query, songs).good.length < 4) {
      const videos = parseRows(await this.search(query, FILTER.videos, signal));
      const known = new Set(songs.map((track) => track.id));
      songs.push(...videos.filter((track) => !known.has(track.id)));
    }
    // It tells how often each song was played: the best measure of fame there is.
    return rankByQuery(query, songs, ({ plays }) => plays ?? 0).slice(0, limit);
  }

  /** Clips, covers, live recordings: everything that is not an official release. */
  async searchVideos(query: string, signal?: AbortSignal): Promise<Track[]> {
    return parseRows(await this.search(query, FILTER.videos, signal));
  }

  async searchCollections(
    kind: CollectionKind,
    query: string,
    { limit = 12, signal }: RequestOptions = {},
  ): Promise<CollectionSummary[]> {
    if (kind !== 'album' && kind !== 'playlist') return [];
    const filter = kind === 'album' ? FILTER.albums : FILTER.playlists;
    return parseCollectionRows(await this.search(query, filter, signal), kind).slice(0, limit);
  }

  async *getStreams(
    track: Track,
    quality: Quality,
    signal?: AbortSignal,
  ): AsyncGenerator<AudioStream, void, void> {
    let lastReason = 'No audio';
    for (const client of this.clients) {
      let player: unknown;
      try {
        player = await this.player(client, track.sourceId, signal);
      } catch (error) {
        if (isAbortError(error)) throw error;
        // One client may be blocked while the next one still works.
        lastReason = error instanceof Error ? error.message : String(error);
        continue;
      }
      if (at(player, 'playabilityStatus', 'status') !== 'OK') {
        lastReason = str(at(player, 'playabilityStatus', 'reason')) ?? lastReason;
        continue;
      }
      yield* streamsFrom(player, client, quality, signal);
    }
    throw new ProviderError('unavailable', this.id, lastReason);
  }

  /** The words of the song; `null` if YouTube Music does not have them. */
  async getWords(videoId: string, signal?: AbortSignal): Promise<SongWords | null> {
    const song = await this.music('next', { videoId, isAudioOnly: true }, MASK.tabs, signal);
    const tab = findAll(song, 'tabRenderer').find((item) =>
      str(at(item, 'endpoint', 'browseEndpoint', 'browseId'))?.startsWith('MPLYt'),
    );
    if (!tab || at(tab, 'unselectable') === true) return null;
    const browseId = at(tab, 'endpoint', 'browseEndpoint', 'browseId');
    return parseWords(await this.music('browse', { browseId }, MASK.words, signal, MUSIC_PHONE));
  }

  async getRadio(track: Track, signal?: AbortSignal): Promise<Track[]> {
    const queue = await this.queue(track.sourceId, `RDAMVM${track.sourceId}`, signal);
    return queue.filter((item) => item.id !== track.id);
  }

  async getTrack(sourceId: string, signal?: AbortSignal): Promise<Track> {
    // YouTube Music names a clip as a song: "Blinding Lights" by The Weeknd, not
    // "The Weeknd - Blinding Lights (Official Video)" by TheWeekndVEVO.
    const queue = await this.queue(sourceId, undefined, signal).catch((error: unknown) => {
      if (isAbortError(error)) throw error;
      return [];
    });
    const song = queue.find((item) => item.sourceId === sourceId);
    if (song) return song;

    for (const client of this.clients) {
      const details = at(await this.player(client, sourceId, signal), 'videoDetails');
      const title = str(at(details, 'title'));
      const author = str(at(details, 'author'));
      if (!title || !author) continue;
      const cover = list(at(details, 'thumbnail', 'thumbnails'))
        .map((item) => str(at(item, 'url')))
        .find((url) => url?.includes('googleusercontent.com'));
      return {
        id: trackId(this.id, sourceId),
        source: this.id,
        sourceId,
        title: tidyTitle(title),
        artist: author.replace(/\s+-\s+Topic$/, '').replace(/VEVO$/, ''),
        durationMs: (num(at(details, 'lengthSeconds')) ?? 0) * 1000,
        artworkUrl: cover ?? `https://i.ytimg.com/vi/${sourceId}/mqdefault.jpg`,
      };
    }
    throw new ProviderError('not_found', this.id, 'Track not found');
  }

  async getCollection(ref: CollectionRef, signal?: AbortSignal): Promise<Collection> {
    const isAlbumPage = ref.sourceId.startsWith('MPREb_');
    let page = await this.music(
      'browse',
      { browseId: isAlbumPage ? ref.sourceId : `VL${ref.sourceId}` },
      undefined,
      signal,
    );
    const header = parseHeader(page);
    const defaults = isAlbumPage
      ? { artist: header.artist, album: header.title, artworkUrl: header.artworkUrl }
      : undefined;
    const tracks = parseRows(page, defaults);
    let token = nextPageToken(page);
    while (token && tracks.length < 1000) {
      page = await this.music('browse', { continuation: token }, undefined, signal);
      const more = parseRows(page, defaults);
      if (more.length === 0) break;
      tracks.push(...more);
      token = nextPageToken(page);
    }
    if (tracks.length === 0) {
      throw new ProviderError('not_found', this.id, 'Playlist is empty or private');
    }
    return {
      ...ref,
      title: header.title ?? 'YouTube Music',
      subtitle: header.subtitle,
      artworkUrl: header.artworkUrl ?? tracks[0]?.artworkUrl,
      trackCount: header.trackCount ?? tracks.length,
      tracks,
      truncated: token !== undefined,
    };
  }

  parseLink(url: URL): LinkTarget | null {
    const track = (id: string | null | undefined): LinkTarget | null =>
      id && /^[\w-]{11}$/.test(id) ? { type: 'track', source: this.id, sourceId: id } : null;

    if (url.hostname === 'youtu.be') return track(url.pathname.slice(1));
    if (!/^((www|m|music)\.)?youtube\.com$/.test(url.hostname)) return null;

    const album = url.pathname.match(/\/browse\/(MPREb_\w+)/)?.[1];
    if (album) {
      return { type: 'collection', ref: { source: this.id, kind: 'album', sourceId: album } };
    }
    const video = url.searchParams.get('v') ?? url.pathname.match(/\/shorts\/([\w-]{11})/)?.[1];
    const playlist = url.searchParams.get('list');
    // "Mix" lists (RD…) are generated per listener; open the song itself instead.
    if (playlist && !(video && playlist.startsWith('RD'))) {
      const kind = playlist.startsWith('OLAK5uy_') ? 'album' : 'playlist';
      return { type: 'collection', ref: { source: this.id, kind, sourceId: playlist } };
    }
    return track(video);
  }

  /** The song and what plays after it. */
  private async queue(
    videoId: string,
    playlistId: string | undefined,
    signal?: AbortSignal,
  ): Promise<Track[]> {
    const json = await this.music(
      'next',
      { videoId, playlistId, isAudioOnly: true, tunerSettingValue: 'AUTOMIX_SETTING_NORMAL' },
      MASK.radio,
      signal,
    );
    return findAll(json, 'playlistPanelVideoRenderer')
      .map(parseQueueRow)
      .filter((item): item is Track => item !== null);
  }

  private async search(query: string, params: string, signal?: AbortSignal): Promise<unknown> {
    const json = await this.music('search', { query, params }, MASK.search, signal);
    const visitor = str(at(json, 'responseContext', 'visitorData'));
    if (visitor && !cache.get('youtube.visitor')) {
      cache.set('youtube.visitor', visitor, VISITOR_TTL_MS);
    }
    return json;
  }

  private music(
    endpoint: 'search' | 'browse' | 'next',
    body: Record<string, unknown>,
    mask: string | undefined,
    signal?: AbortSignal,
    client = MUSIC_WEB,
  ): Promise<unknown> {
    return postJson(
      this.id,
      `${MUSIC_API}/${endpoint}?prettyPrint=false`,
      { context: { client: client.context }, ...body },
      {
        signal,
        headers: {
          'User-Agent': client.userAgent,
          Origin: 'https://music.youtube.com',
          ...(mask ? { 'X-Goog-FieldMask': mask } : {}),
        },
      },
    );
  }

  private player(client: YouTubeClient, videoId: string, signal?: AbortSignal): Promise<unknown> {
    const visitor = cache.get('youtube.visitor');
    return postJson(
      this.id,
      `${PLAYER_API}?prettyPrint=false`,
      {
        context: {
          client: {
            ...client.context,
            userAgent: client.userAgent,
            hl: 'en',
            gl: 'US',
            ...(visitor ? { visitorData: visitor } : {}),
          },
        },
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      },
      {
        signal,
        headers: {
          'User-Agent': client.userAgent,
          'X-YouTube-Client-Name': client.headerId,
          'X-YouTube-Client-Version': String(client.context.clientVersion),
          'X-Goog-FieldMask': MASK.player,
          ...(visitor ? { 'X-Goog-Visitor-Id': visitor } : {}),
        },
      },
    );
  }
}

function nextPageToken(page: unknown): string | undefined {
  return str(at(findFirst(page, 'continuationCommand'), 'token'));
}

async function* streamsFrom(
  player: unknown,
  client: YouTubeClient,
  quality: Quality,
  signal?: AbortSignal,
): AsyncGenerator<AudioStream, void, void> {
  const headers = { 'User-Agent': client.userAgent };
  const formats = list(at(player, 'streamingData', 'adaptiveFormats')).flatMap((format) => {
    const url = str(at(format, 'url'));
    const mime = str(at(format, 'mimeType'));
    // AAC only: every Android phone decodes it in hardware.
    if (!url || !mime?.startsWith('audio/mp4')) return [];
    return [
      {
        url,
        itag: str(at(format, 'itag')) ?? '',
        bitrate: num(at(format, 'bitrate')) ?? 0,
        contentLength: num(at(format, 'contentLength')),
        loudnessDb: num(at(format, 'loudnessDb')),
      },
    ];
  });
  formats.sort((a, b) => (quality === 'high' ? b.bitrate - a.bitrate : a.bitrate - b.bitrate));
  const best = formats[0];

  for (const way of client.delivery) {
    if (way === 'file' && best) {
      yield {
        url: best.url,
        kind: 'progressive',
        mimeType: 'audio/mp4',
        headers,
        contentLength: best.contentLength,
        formatKey: `yt${best.itag}`,
        bitrate: best.bitrate,
        loudnessDb: best.loudnessDb,
      };
    }
    const manifest = str(at(player, 'streamingData', 'hlsManifestUrl'));
    if (way === 'hls' && manifest) {
      const audio = pickAudioPlaylist(await getText('youtube', manifest, { headers, signal }), quality);
      if (!audio) continue;
      yield {
        url: audio.url,
        kind: 'hls',
        mimeType: 'application/x-mpegURL',
        headers,
        formatKey: `yt${audio.group}`,
        loudnessDb: best?.loudnessDb,
      };
    }
  }
}

/** The manifest lists video too; pointing the player straight at the audio saves its loading. */
export function pickAudioPlaylist(manifest: string, quality: Quality): { url: string; group: string } | null {
  const playlists = manifest
    .split('\n')
    .filter((line) => line.startsWith('#EXT-X-MEDIA:') && line.includes('TYPE=AUDIO'))
    .flatMap((line) => {
      const url = line.match(/URI="([^"]+)"/)?.[1];
      const group = line.match(/GROUP-ID="([^"]+)"/)?.[1];
      return url && group ? [{ url, group }] : [];
    })
    // Group ids are format numbers: 233 is 48 kbps, 234 is 128 kbps.
    .sort((a, b) => a.group.localeCompare(b.group));
  return (quality === 'high' ? playlists[playlists.length - 1] : playlists[0]) ?? null;
}
