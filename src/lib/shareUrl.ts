import type { Track } from '@/providers/types';

/** A public page of the track, to share with people who do not have the app. */
export function shareUrl(track: Track): string {
  const id = track.sourceId;
  switch (track.source) {
    case 'youtube':
      return `https://music.youtube.com/watch?v=${id}`;
    case 'deezer':
      return `https://www.deezer.com/track/${id}`;
    case 'spotify':
      return `https://open.spotify.com/track/${id}`;
    case 'yandex':
      return `https://music.yandex.ru/track/${id}`;
    case 'apple':
      return `https://music.apple.com/song/${id}`;
    default:
      // SoundCloud and Audius addresses are built from names, not from ids.
      return `https://music.youtube.com/search?q=${encodeURIComponent(`${track.artist} ${track.title}`.trim())}`;
  }
}
