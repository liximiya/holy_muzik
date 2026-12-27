import { artistKey, isNamedLike, songName } from './matching';
import { trackId, type IMusicProvider, type RequestOptions, type Track } from './types';

/** A song as Android describes it. */
export interface PhoneSong {
  id: string;
  title: string;
  artist?: string;
  album?: string;
  cover: string;
  durationMs: number;
  /** The name of the file, for songs without tags. */
  file?: string;
}

/** Files are often called «Artist - Title.mp3» while their tags are empty. */
export function describeSong(song: PhoneSong): Track {
  const name = (song.file ?? '').replace(/\.\w{2,5}$/, '').replace(/_/g, ' ');
  const [first, ...rest] = name.split(/\s+[-–—]\s+/);
  const isTagged = song.artist !== undefined && song.artist !== '<unknown>';
  const isNamed = !isTagged && rest.length > 0 && !!first;
  return {
    id: trackId('local', song.id),
    source: 'local',
    sourceId: song.id,
    title: isNamed ? rest.join(' - ') : song.title,
    artist: isTagged ? (song.artist ?? '') : isNamed ? first : '',
    album: song.album,
    durationMs: song.durationMs,
    artworkUrl: song.cover,
  };
}

/** What the user has written about a song themselves. `null` is what the file says. */
export interface OwnWords {
  title: string | null;
  artist: string | null;
  ownCover: string | null;
}

export function inOwnWords(track: Track, { title, artist, ownCover }: OwnWords): Track {
  return {
    ...track,
    title: title ?? track.title,
    artist: artist ?? track.artist,
    artworkUrl: ownCover ?? track.artworkUrl,
  };
}

/** Music that is already on the phone: its own files and the downloads. Nothing is sent anywhere. */
export class LocalProvider implements IMusicProvider {
  readonly id = 'local' as const;
  readonly name = 'MP3';
  /** The app connects the real list at the start; here there is no Android to ask. */
  load: () => Promise<Track[]> = async () => [];

  async searchTracks(query: string, { limit = 20 }: RequestOptions = {}): Promise<Track[]> {
    const wanted = songName(query);
    const songs = await this.load();
    return songs
      .filter(
        ({ title, artist }) =>
          isNamedLike(query, title) ||
          artistKey(artist) === artistKey(query) ||
          songName(`${artist} ${title}`).includes(wanted),
      )
      .slice(0, limit);
  }
}
