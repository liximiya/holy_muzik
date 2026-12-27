import { at, findAll, findFirst, list, num, str } from '@/lib/json';

import { tidyTitle } from '../matching';
import { trackId, type CollectionSummary, type SongWords, type Track } from '../types';

/** Readers for the renderer trees returned by YouTube Music. */

interface Run {
  text: string;
  browseId?: string;
}

function runsOf(value: unknown): Run[] {
  return list(at(value, 'runs')).flatMap((run) => {
    const text = str(at(run, 'text'));
    if (!text) return [];
    return [{ text, browseId: str(at(run, 'navigationEndpoint', 'browseEndpoint', 'browseId')) }];
  });
}

export function textOf(value: unknown): string | undefined {
  const text = runsOf(value)
    .map((run) => run.text)
    .join('')
    .trim();
  return text || undefined;
}

/** "Artist & Artist • Album • 3:45" → groups between the dots. */
function groupsOf(value: unknown): Run[][] {
  const groups: Run[][] = [[]];
  for (const run of runsOf(value)) {
    if (run.text.trim() === '•') groups.push([]);
    else groups[groups.length - 1]?.push(run);
  }
  return groups.filter((group) => group.length > 0);
}

const join = (group: Run[] | undefined): string | undefined =>
  group
    ?.map((run) => run.text)
    .join('')
    .trim() || undefined;

/**
 * Several artists are separate links with a sign between them, and a name with such a sign of its
 * own is one link: «PHARAOH & Boulevard Depo» are two, «Miyagi & Эндшпиль» are one.
 */
const joinArtists = (group: Run[] | undefined): string | undefined =>
  join(group?.map((run) => (run.browseId || !/^\s*(?:&|,|and|и)\s*$/.test(run.text) ? run : { text: ', ' })));

const DURATION = /^(\d+:)?\d{1,2}:\d{2}$/;

export function parseDuration(text: string | undefined): number {
  if (!text || !DURATION.test(text)) return 0;
  return text.split(':').reduce((total, part) => total * 60 + Number(part), 0) * 1000;
}

/** "1.9B plays", "26M views" → 1900000000, 26000000. */
export function parseCount(text: string | undefined): number | undefined {
  const match = text?.match(/^([\d.,]+)\s*([KMB])?\s*(plays|views)/i);
  if (!match?.[1]) return undefined;
  const scale = { K: 1e3, M: 1e6, B: 1e9 }[match[2]?.toUpperCase() ?? ''] ?? 1;
  const value = num(match[1].replace(/,/g, ''));
  return value === undefined ? undefined : Math.round(value * scale);
}

function biggestThumbnail(value: unknown): string | undefined {
  const thumbnails = list(findFirst(value, 'thumbnails'));
  return str(at(thumbnails[thumbnails.length - 1], 'url'));
}

function coverFor(videoId: string, thumbnail: string | undefined): string {
  // Album covers are square; video frames get a clean 16:9 address without black bars.
  if (thumbnail?.includes('googleusercontent.com')) return thumbnail;
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}

function isExplicit(badges: unknown): boolean {
  return findAll(badges, 'iconType').includes('MUSIC_EXPLICIT_BADGE');
}

export interface RowDefaults {
  artist?: string;
  album?: string;
  artworkUrl?: string;
}

/** One row of search results, a playlist or an album. */
export function parseRow(row: unknown, defaults: RowDefaults = {}): Track | null {
  const videoId =
    str(at(row, 'playlistItemData', 'videoId')) ?? str(findFirst(at(row, 'overlay'), 'videoId'));
  const columns = list(at(row, 'flexColumns')).map((column) =>
    at(column, 'musicResponsiveListItemFlexColumnRenderer', 'text'),
  );
  const title = textOf(columns[0]);
  if (!videoId || !title) return null;

  let artist: string | undefined;
  let album: string | undefined;
  let duration = textOf(at(row, 'fixedColumns', 0, 'musicResponsiveListItemFixedColumnRenderer', 'text'));
  let plays: number | undefined;
  for (const group of columns.slice(1).flatMap(groupsOf)) {
    const text = join(group);
    if (!text) continue;
    const count = parseCount(text);
    if (DURATION.test(text)) duration = text;
    else if (count !== undefined) plays = count;
    else if (group.some((run) => run.browseId?.startsWith('MPREb_'))) album = text;
    else if (!artist && !/^(Song|Video|Episode)$/.test(text)) artist = joinArtists(group);
  }
  artist ??= defaults.artist;
  if (!artist) return null;
  const thumbnail = biggestThumbnail(at(row, 'thumbnail')) ?? defaults.artworkUrl;
  return {
    id: trackId('youtube', videoId),
    source: 'youtube',
    sourceId: videoId,
    title: tidyTitle(title),
    artist,
    album: album ?? defaults.album,
    durationMs: parseDuration(duration),
    artworkUrl: coverFor(videoId, thumbnail),
    explicit: isExplicit(at(row, 'badges')),
    plays,
  };
}

export function parseRows(json: unknown, defaults?: RowDefaults): Track[] {
  return findAll(json, 'musicResponsiveListItemRenderer')
    .map((row) => parseRow(row, defaults))
    .filter((track): track is Track => track !== null);
}

/** One row of the "up next" panel, which is what a radio is. */
export function parseQueueRow(row: unknown): Track | null {
  const videoId = str(at(row, 'videoId'));
  const title = textOf(at(row, 'title'));
  const [artists, second] = groupsOf(at(row, 'longBylineText'));
  const artist = joinArtists(artists);
  if (!videoId || !title || !artist) return null;
  const album = second?.some((run) => run.browseId?.startsWith('MPREb_')) ? join(second) : undefined;
  return {
    id: trackId('youtube', videoId),
    source: 'youtube',
    sourceId: videoId,
    title: tidyTitle(title),
    artist,
    album,
    durationMs: parseDuration(textOf(at(row, 'lengthText'))),
    artworkUrl: coverFor(videoId, biggestThumbnail(at(row, 'thumbnail'))),
    explicit: isExplicit(at(row, 'badges')),
  };
}

/** The page of lyrics. With timestamps it comes in one form, without them in another. */
export function parseWords(json: unknown): SongWords | null {
  const lines = list(findFirst(json, 'timedLyricsData')).flatMap((row) => {
    const startMs = num(at(row, 'cueRange', 'startTimeMilliseconds'));
    const endMs = num(at(row, 'cueRange', 'endTimeMilliseconds'));
    const text = str(at(row, 'lyricLine'))?.replace(/^[♪\s]+$/, '') ?? '';
    return startMs === undefined || endMs === undefined ? [] : [{ startMs, endMs, text }];
  });
  if (lines.some(({ text }) => text !== '')) return { lines, plain: null };
  const plain = textOf(at(findFirst(json, 'musicDescriptionShelfRenderer'), 'description'));
  return plain ? { lines: [], plain } : null;
}

export interface CollectionHeader {
  title?: string;
  subtitle?: string;
  artist?: string;
  artworkUrl?: string;
  trackCount?: number;
}

export function parseHeader(json: unknown): CollectionHeader {
  const header =
    findFirst(json, 'musicResponsiveHeaderRenderer') ?? findFirst(json, 'musicDetailHeaderRenderer');
  const count = textOf(at(header, 'secondSubtitle'))?.match(/([\d,]+)\s+(songs?|tracks?)/)?.[1];
  const artist = textOf(at(header, 'straplineTextOne'));
  return {
    title: textOf(at(header, 'title')),
    subtitle: artist ?? textOf(at(header, 'subtitle')),
    artist,
    artworkUrl: biggestThumbnail(at(header, 'thumbnail')),
    trackCount: count ? num(count.replace(/,/g, '')) : undefined,
  };
}

/** Albums and playlists in search results. */
export function parseCollectionRows(json: unknown, kind: 'album' | 'playlist'): CollectionSummary[] {
  return findAll(json, 'musicResponsiveListItemRenderer').flatMap((row) => {
    const id = str(at(row, 'navigationEndpoint', 'browseEndpoint', 'browseId'));
    const columns = list(at(row, 'flexColumns')).map((column) =>
      at(column, 'musicResponsiveListItemFlexColumnRenderer', 'text'),
    );
    const title = textOf(columns[0]);
    if (!id || !title) return [];
    const details = groupsOf(columns[1])
      .map(join)
      .filter((text) => text && !/^(Album|EP|Single|Playlist|.*\b(views|songs|tracks))$/.test(text));
    return [
      {
        source: 'youtube' as const,
        kind,
        sourceId: id.replace(/^VL/, ''),
        title,
        subtitle: details.join(' · ') || undefined,
        artworkUrl: biggestThumbnail(at(row, 'thumbnail')),
      },
    ];
  });
}
