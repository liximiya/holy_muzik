import { AppleMusicProvider } from './AppleMusicProvider';
import { AudiusProvider } from './AudiusProvider';
import { DeezerMetadataProvider } from './DeezerMetadataProvider';
import { LocalProvider } from './LocalProvider';
import { SoundCloudProvider } from './SoundCloudProvider';
import { SpotifyProvider } from './SpotifyProvider';
import { YandexMusicProvider } from './YandexMusicProvider';
import { YouTubeMusicProvider } from './YouTubeMusicProvider';
import type { IMusicProvider, SourceId } from './types';

export const youtube = new YouTubeMusicProvider();
export const deezer = new DeezerMetadataProvider();
export const yandex = new YandexMusicProvider();
export const audius = new AudiusProvider();
export const local = new LocalProvider();

/**
 * Every music service the app knows. Order matters twice: it is the order of
 * search results and the order in which a missing audio stream is looked for.
 *
 * Adding a service = one class implementing `IMusicProvider` + one line here
 * + its id in `SourceId`.
 */
export const providers: readonly IMusicProvider[] = [
  youtube,
  new SoundCloudProvider(),
  deezer,
  yandex,
  new AppleMusicProvider(),
  audius,
  new SpotifyProvider(),
  local,
];

const byId = new Map<SourceId, IMusicProvider>(providers.map((item) => [item.id, item]));

export function providerOf(source: SourceId): IMusicProvider {
  const provider = byId.get(source);
  if (!provider) throw new Error(`Unknown music source: ${source}`);
  return provider;
}

/** Spotify is missing on purpose: it cannot be searched without an account. */
export const SEARCHABLE: readonly SourceId[] = [
  'youtube',
  'soundcloud',
  'deezer',
  'yandex',
  'apple',
  'audius',
  'local',
];
