import { trackId, type Track } from '@/providers/types';

/**
 * Reads a list of songs from plain text. This is the way in for players without
 * public links (VK, Zvuk, local files): export services such as TuneMyMusic or
 * Exportify give CSV, desktop players give M3U, and anyone can type
 * "Artist - Title" by hand.
 */
export interface TextEntry {
  artist: string;
  title: string;
  durationMs: number;
  album?: string;
  /** If the list says exactly which song it is, there is nothing to look for. */
  track?: Track;
  /** The playlist the song is in, if the list holds more than one. */
  playlist?: string;
}

const HEADERS = {
  title: /^(track ?name|title|song|name|название|трек)$/i,
  artist: /^(artist ?name(\(s\))?|artists?|исполнитель|артист)$/i,
  durationMs: /^(track )?duration \(ms\)$/i,
  album: /^(album( ?name)?|альбом)$/i,
  spotify: /^(track uri|spotify uri|spotify( -)? id)$/i,
  playlist: /^(playlist( ?name)?|плейлист)$/i,
};

/** `address` may be "spotify:track:…", a link or only the id. */
export function knownSong(entry: Omit<TextEntry, 'track'>, address: string | undefined): TextEntry {
  const sourceId = address?.match(
    /^(?:spotify:track:|https:\/\/open\.spotify\.com\/track\/)?(\w{22})\b/,
  )?.[1];
  if (!sourceId) return entry;
  const { title, artist, album, durationMs } = entry;
  const id = trackId('spotify', sourceId);
  return { ...entry, track: { id, source: 'spotify', sourceId, title, artist, album, durationMs } };
}

function splitCsvRow(row: string, separator: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < row.length; i++) {
    const char = row[i];
    if (quoted) {
      if (char === '"' && row[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === separator) {
      cells.push(cell.trim());
      cell = '';
    } else cell += char;
  }
  cells.push(cell.trim());
  return cells;
}

function parseCsv(rows: string[]): TextEntry[] | null {
  const head = rows[0] ?? '';
  const separator = [',', ';', '\t'].find((char) => head.includes(char));
  if (!separator) return null;
  const names = splitCsvRow(head, separator);
  const indexOf = (pattern: RegExp) => names.findIndex((name) => pattern.test(name));
  const title = indexOf(HEADERS.title);
  const artist = indexOf(HEADERS.artist);
  const duration = indexOf(HEADERS.durationMs);
  const album = indexOf(HEADERS.album);
  const spotify = indexOf(HEADERS.spotify);
  const playlist = indexOf(HEADERS.playlist);
  if (title === -1 || artist === -1) return null;
  return rows.slice(1).flatMap((row) => {
    const cells = splitCsvRow(row, separator);
    const entry = {
      title: cells[title] ?? '',
      artist: (cells[artist] ?? '').replace(/;\s*/g, ', '),
      durationMs: Number(cells[duration]) || 0,
      album: cells[album] || undefined,
      playlist: cells[playlist] || undefined,
    };
    return entry.title && entry.artist ? [knownSong(entry, cells[spotify])] : [];
  });
}

function parseLine(line: string): TextEntry | null {
  const info = line.match(/^#EXTINF:\s*(-?\d+)[^,]*,(.+)$/i);
  if (!info && line.startsWith('#')) return null;
  const text = (info?.[2] ?? line)
    .replace(/^\s*\d{1,4}[.)]\s+/, '') // "12. Artist - Title"
    .replace(/\s+\(?\d{1,2}:\d{2}\)?$/, '') // trailing "3:45"
    .trim();
  const parts = text.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (!parts?.[1] || !parts[2]) return null;
  return {
    artist: parts[1].trim(),
    title: parts[2].trim(),
    durationMs: Math.max(0, Number(info?.[1] ?? 0)) * 1000,
  };
}

export function parseTextList(text: string): TextEntry[] {
  const rows = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter(Boolean);
  return parseCsv(rows) ?? rows.flatMap((row) => parseLine(row) ?? []);
}

export function withoutRepeats(entries: readonly TextEntry[]): TextEntry[] {
  const seen = new Set<string>();
  return entries.filter(({ artist, title }) => {
    const key = `${artist}|${title}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
