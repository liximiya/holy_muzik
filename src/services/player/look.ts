import HolyPlayer, { type ArtworkLook } from 'holy-player';
import { create } from 'zustand';

import { artworkAt } from '@/lib/artwork';
import { useDownloads } from '@/store/downloads';
import { selectTrack, usePlayer } from '@/store/player';
import { color, DAWN } from '@/theme';

const NEUTRAL: ArtworkLook = {
  mesh: DAWN,
  accent: '#FFE3C8',
  glow: '#7A4A2A',
  halo: color.light,
  surface: '#2A1622',
};

/** The colours everything takes from the cover of the current song. */
export const useLook = create<ArtworkLook>()(() => NEUTRAL);

/** Recalculates the look when the track changes. The native side does the work and caches it. */
export function followArtwork(): () => void {
  let latest: string | undefined;
  const update = () => {
    const track = selectTrack(usePlayer.getState());
    // Files of one folder share one address of a cover that may not exist.
    const key = track && `${track.id} ${track.artworkUrl}`;
    if (key === latest) return;
    latest = key;
    // Only the colours matter, so it is the smallest size every service has.
    const saved = track && useDownloads.getState().items[track.id]?.cover;
    const url = saved ?? artworkAt(track?.artworkUrl, 120);
    if (!track || !url) {
      useLook.setState(NEUTRAL);
      return;
    }
    HolyPlayer.analyseArtwork(url)
      .then((look) => {
        if (key === latest) useLook.setState(look);
      })
      .catch(() => {
        if (key === latest) useLook.setState(NEUTRAL);
      });
  };
  update();
  return usePlayer.subscribe(update);
}
