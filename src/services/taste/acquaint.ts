import type { Opinion } from '@/db/taste';
import { artistKey } from '@/providers/matching';
import { deezer, yandex } from '@/providers/registry';
import type { CollectionSummary } from '@/providers/types';
import { rememberArtist, savedArtist } from '@/services/artists';
import { isSourceEnabled } from '@/store/settings';

import { kinOfArtist } from './advice';
import { say, takeBack } from './opinions';
import { artistOpinion, drawPortrait } from './portrait';

type Place = Pick<CollectionSummary, 'source' | 'sourceId'>;

/** An artist to choose from. */
export interface Face {
  /** The name as it is compared. Those who share a name have the same one. */
  key: string;
  name: string;
  artworkUrl?: string;
  /** Tells apart those of the same name. */
  place?: Place;
}

const faceOf = ({
  title,
  artworkUrl,
  source,
  sourceId,
}: Place & { title: string; artworkUrl?: string }): Face => ({
  key: artistKey(title),
  name: title,
  artworkUrl,
  place: { source, sourceId },
});

export const faceId = ({ key, place }: Face) => (place ? `${place.source}:${place.sourceId}` : key);

/** Whether both are the same person, as far as it is known. */
export const isSameFace = (a: Face, b: Face) =>
  a.key === b.key && (!a.place || !b.place || faceId(a) === faceId(b));

/** Those everybody has heard of: one question brings them all together with their photos. */
export async function popularFaces(signal?: AbortSignal): Promise<Face[]> {
  try {
    if (isSourceEnabled('yandex')) return (await yandex.getPopularArtists(signal)).map(faceOf);
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  return (await deezer.getPopularArtists(signal)).map(faceOf);
}

export async function facesFor(query: string, signal?: AbortSignal): Promise<Face[]> {
  const provider = isSourceEnabled('yandex') ? yandex : deezer;
  return (await provider.searchCollections('artist', query, { limit: 18, signal })).map(faceOf);
}

const NEAR = 6;

/** Whoever likes one artist most likely knows some of these. The answer is of use for the playlists too. */
export async function facesNear(face: Face, isShown: (key: string) => boolean): Promise<Face[]> {
  const { name } = face;
  remember(face);
  const kin = await kinOfArtist(name);
  return kin
    .filter(({ key }) => !isShown(key))
    .slice(0, NEAR)
    .map((one) => faceOf({ ...one, title: one.name }));
}

function remember({ name, artworkUrl, place }: Face): void {
  if (place) rememberArtist(name, { ...place, title: name, artworkUrl });
}

/** Those the user listens to most, as far as it is known how they look. */
export async function ownFaces(): Promise<Face[]> {
  const { loved } = await drawPortrait();
  return loved.flatMap(({ key, name }) => {
    const known = savedArtist(name);
    return known?.artworkUrl ? { ...faceOf(known), key, name } : [];
  });
}

/** Artists the user has already named. */
export function facesIn(opinions: readonly Opinion[]): Face[] {
  return opinions
    .filter(({ id, verdict }) => verdict === 'more' && id.startsWith('artist:'))
    .map(({ name, artworkUrl }) => ({ key: artistKey(name), name, artworkUrl: artworkUrl ?? undefined }));
}

/** Tells whether anything has changed. */
export async function rememberFaces(before: readonly Face[], now: readonly Face[]): Promise<boolean> {
  const had = new Set(before.map(({ key }) => key));
  const has = new Set(now.map(({ key }) => key));
  const added = now.filter(({ key }) => !had.has(key));
  const gone = before.filter(({ key }) => !has.has(key));
  now.forEach(remember);
  // The one chosen first is the dearest, and the latest word stands at the top.
  for (const { name, artworkUrl } of [...added].reverse()) await say('more', { artist: name, artworkUrl });
  for (const { key } of gone) await takeBack(artistOpinion(key));
  return added.length + gone.length > 0;
}
