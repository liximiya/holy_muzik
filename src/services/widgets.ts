import HolyPlayer from 'holy-player';

import { queryClient } from '@/lib/queryClient';
import { selectTrack, usePlayer } from '@/store/player';

import { lyricsQuery, soundLength } from './lyrics';
import { parseLrc } from './lyrics/lrc';

/** Gives the widgets on the home screen the words of the song that is playing. */
export function followLyrics(): void {
  let latest: string | undefined;
  usePlayer.subscribe((state) => {
    const track = selectTrack(state);
    // Only when the player itself has reached the song, or it would ignore its words.
    if (!track || !state.isPlaying) return;
    const soundMs = soundLength(track, state);
    const now = `${track.id} ${soundMs}`;
    if (now === latest) return;
    latest = now;
    queryClient
      .fetchQuery(lyricsQuery(track, soundMs))
      .then((found) => found?.synced ?? '')
      .catch(() => '')
      .then((synced) => {
        if (now !== latest) return;
        // An empty list is news too: a song without words gets a larger cover.
        const lines = parseLrc(synced).map(({ timeMs, text }) => [timeMs, text]);
        return HolyPlayer.setLyrics(track.id, JSON.stringify(lines));
      })
      .catch(() => undefined);
  });
}
