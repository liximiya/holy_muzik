import { eq } from 'drizzle-orm';
import HolyPlayer from 'holy-player';

import { db, prepareDatabase } from '@/db/client';
import { matches } from '@/db/schema';
import { providers, youtube } from '@/providers/registry';
import { findMatches, SourceResolver, type MatchMemory } from '@/providers/SourceResolver';
import { ProviderError, type Track } from '@/providers/types';
import { provideArtwork } from '@/services/artwork';
import { selectTrack, usePlayer } from '@/store/player';
import { isSourceEnabled, useSettings } from '@/store/settings';

/** Which recordings on other services have turned out to be the same. */
const memory: MatchMemory = {
  async get(trackId) {
    await prepareDatabase();
    const [row] = await db.select().from(matches).where(eq(matches.trackId, trackId));
    return row ? (JSON.parse(row.match) as Track) : null;
  },
  async set(trackId, match, score) {
    await prepareDatabase();
    const values = { trackId, match: JSON.stringify(match), score };
    await db.insert(matches).values(values).onConflictDoUpdate({ target: matches.trackId, set: values });
  },
};

export const resolver = new SourceResolver({ providers, isEnabled: isSourceEnabled, memory });

/** The same recording on YouTube Music: the one that gives the sound, or looked up now. */
export async function findOnYouTube(track: Track, signal?: AbortSignal): Promise<Track | undefined> {
  if (track.source === 'youtube') return track;
  const known = await memory.get(track.id);
  if (known?.source === 'youtube') return known;
  return (await findMatches(youtube, track, signal))[0]?.track;
}

/** YouTube says how much louder than its reference level a track is; undo exactly that. */
function gainOf(loudnessDb: number | undefined): number {
  return loudnessDb && loudnessDb > 0 ? 10 ** (-loudnessDb / 20) : 1;
}

/** Answers the native player's question "where is the audio of this track?". */
export function answerPlayer(): void {
  HolyPlayer.addListener('onResolve', async (request) => {
    try {
      const track = JSON.parse(request.track) as Track;
      const settings = useSettings.getState();
      const quality =
        request.purpose === 'download'
          ? settings.downloadQuality
          : request.isMetered
            ? settings.mobileQuality
            : settings.wifiQuality;
      const { stream, from } = await resolver.resolve(track, quality, request.retry);
      await HolyPlayer.resolve(request.requestId, {
        url: stream.url,
        kind: stream.kind,
        mimeType: stream.mimeType,
        headers: stream.headers,
        contentLength: stream.contentLength,
        // Must begin with the track id: that is how the player finds what it has on disk.
        cacheKey: `${track.id}/${from.id}/${stream.formatKey}`,
        gain: gainOf(stream.loudnessDb),
      });
      void provideArtwork(track, from.artworkUrl);
      if (selectTrack(usePlayer.getState())?.id === track.id) {
        usePlayer.setState({ playingFrom: from.source });
      }
    } catch (error) {
      const code = error instanceof ProviderError ? error.code : 'unavailable';
      const message = error instanceof Error ? error.message : String(error);
      await HolyPlayer.reject(request.requestId, code, message);
    }
  });
}
