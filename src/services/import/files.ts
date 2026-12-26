import type { PickedText } from 'holy-player';

import { at, list, num, str } from '@/lib/json';

import { knownSong, parseTextList, withoutRepeats, type TextEntry } from './textList';

/** One list of songs out of a file. */
export interface FoundList {
  title: string;
  /** What the user has marked as liked, and not a playlist. */
  isLiked: boolean;
  songs: TextEntry[];
}

/**
 * Which files are needed out of an archive. Spotify sends one to whoever asks for their data, and
 * there is much more in it than lists of songs.
 */
export const WANTED_FILES = '^(YourLibrary|Playlist\\w*)\\.json$|\\.(csv|txt|m3u8?)$';

const LIKED = /liked|favou?rite|yourlibrary|любим|избран|нравится/i;

/** The data of a Spotify user: names of its fields differ from file to file. */
function songsOf(rows: unknown[]): TextEntry[] {
  return rows.flatMap((row) => {
    const title = str(at(row, 'track')) ?? str(at(row, 'trackName'));
    const artist = str(at(row, 'artist')) ?? str(at(row, 'artistName'));
    if (!title || !artist) return [];
    const album = str(at(row, 'album')) ?? str(at(row, 'albumName'));
    const durationMs = num(at(row, 'durationMs')) ?? 0;
    const uri = str(at(row, 'uri')) ?? str(at(row, 'trackUri'));
    return [knownSong({ title, artist, album, durationMs }, uri)];
  });
}

function fromJson(text: string, title: string): FoundList[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return [];
  }
  return [
    { title, isLiked: true, songs: songsOf(list(at(json, 'tracks'))) },
    ...list(at(json, 'playlists')).map((playlist) => ({
      title: str(at(playlist, 'name')) ?? title,
      isLiked: false,
      songs: songsOf(list(at(playlist, 'items')).map((item) => at(item, 'track'))),
    })),
  ];
}

function fromText(text: string, title: string): FoundList[] {
  // One table may hold several playlists.
  const parts = new Map<string, TextEntry[]>();
  for (const song of parseTextList(text)) {
    const name = song.playlist ?? title;
    parts.set(name, [...(parts.get(name) ?? []), song]);
  }
  return [...parts].map(([name, songs]) => ({ title: name, isLiked: LIKED.test(name), songs }));
}

/** Everything that can be taken over from a file the user has chosen. */
export function listsIn({ name, text }: PickedText): FoundList[] {
  const title = name
    .replace(/\.\w+$/, '')
    .replace(/_+/g, ' ')
    .trim();
  const isJson = /^\s*[[{]/.test(text.slice(0, 200).replace(/^\uFEFF/, ''));
  const found = isJson ? fromJson(text.replace(/^\uFEFF/, ''), title) : fromText(text, title);
  return found
    .map((part) => ({ ...part, songs: withoutRepeats(part.songs) }))
    .filter(({ songs }) => songs.length > 0);
}
