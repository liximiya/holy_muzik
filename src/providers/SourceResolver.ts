import { isAbortError } from '@/lib/http';

import { bestMatches, blendTracks, isFoundByLyrics, mayBeLine, rankByQuery } from './matching';
import {
  ProviderError,
  type AudioStream,
  type IMusicProvider,
  type MergedTrack,
  type Quality,
  type SourceId,
  type Track,
} from './types';

export interface ResolvedAudio {
  stream: AudioStream;
  /** Where the sound comes from. Differs from the requested track after a fallback. */
  from: Track;
}

/** Remembers which recording was found for a track, so the search happens once. */
export interface MatchMemory {
  get(trackId: string): Promise<Track | null>;
  set(trackId: string, match: Track, score: number): Promise<void>;
}

export interface SourceResolverOptions {
  providers: readonly IMusicProvider[];
  memory?: MatchMemory;
  /** Services switched off in the settings are neither searched nor played. */
  isEnabled?: (source: SourceId) => boolean;
}

interface SearchOptions {
  signal?: AbortSignal;
  /** How much nearer a song is to the user than others with the same name. 1 = no nearer. */
  closeness?: (track: Track) => number;
}

interface Session {
  attempts: AsyncGenerator<ResolvedAudio, void, void>;
  current: ResolvedAudio | null;
  resolvedAt: number;
  pending: Promise<ResolvedAudio> | null;
}

/** Stream addresses live for about six hours; refresh them well before that. */
const FRESH_FOR_MS = 4 * 60 * 60 * 1000;
/**
 * A stream refused right after it was found is bad, so the next one is tried. One
 * refused later has merely expired or is tied to the previous network (Wi-Fi →
 * mobile): asking again from the start gives the same good quality.
 */
const PROVEN_AFTER_MS = 45_000;
const MAX_SESSIONS = 60;

/** How much the opinion of a service about what is popular is worth. */
const AUTHORITY: Partial<Record<SourceId, number>> = { yandex: 1, apple: 1, youtube: 1, deezer: 0.6 };
/** A song known everywhere and played a billion times beats its namesake. */
const fame = ({ foundOn, plays = 0 }: MergedTrack) =>
  (1 + foundOn.length / 10) * (1 + Math.log10(1 + plays) / 10);
/** The first rows wait this long for all the most respected services, then for two of them. */
const LEAD_MS = 900;
/** After this time whatever has been found is shown. */
const PATIENCE_MS = 2800;
/** So many rows are in sight at once. */
const ON_SCREEN = 7;
/** These services also look inside the words of songs, and to a line of one they answer best. */
const READ_LYRICS: readonly SourceId[] = ['yandex', 'apple'];

/** Songs with these words: first come the ones from the services that have read them. */
function findByLine(
  query: string,
  answers: readonly { tracks: Track[]; weight: number; source: SourceId }[],
): MergedTrack[] {
  // Each of the two knows the songs of its own part of the world better.
  const expert: SourceId = /\p{Script=Cyrillic}/u.test(query) ? 'yandex' : 'apple';
  const weighed = answers.map(({ source, tracks, weight }) => ({
    tracks,
    weight: source === expert ? weight * 1.5 : weight,
  }));
  const found = blendTracks(weighed, { rate: fame, head: 1 });
  const knows = ({ foundOn }: MergedTrack) => foundOn.some((id) => READ_LYRICS.includes(id));
  return [...found.filter(knows), ...found.filter((track) => !knows(track))];
}

/**
 * Single entry point to all music services: merged search without duplicates
 * and audio for any track, wherever the track itself was found.
 */
export class SourceResolver {
  private readonly sessions = new Map<string, Session>();
  private readonly isEnabled: (source: SourceId) => boolean;

  constructor(private readonly options: SourceResolverOptions) {
    this.isEnabled = options.isEnabled ?? (() => true);
  }

  /**
   * Asks all services at once. `onUpdate` fires as soon as the first rows are worth showing
   * and after each later answer, with everything merged so far. The rows that are already on
   * the screen do not move under the finger. Throws if nothing is found because of failures.
   */
  async search(
    query: string,
    sources: readonly SourceId[],
    onUpdate: (tracks: MergedTrack[], isByLyrics: boolean) => void,
    { signal, closeness = () => 1 }: SearchOptions = {},
  ): Promise<{ tracks: MergedTrack[]; isByLyrics: boolean }> {
    const asked = this.options.providers.filter(
      (provider) => sources.includes(provider.id) && this.isEnabled(provider.id),
    );
    const answers: { tracks: Track[]; weight: number; source: SourceId }[] = [];
    const failed: SourceId[] = [];
    let reason: unknown;
    let rows: MergedTrack[] = [];
    let isLine = false;
    let isOpen = false;

    const rate = (track: MergedTrack) => fame(track) * closeness(track);
    const show = () => {
      const found = isLine ? findByLine(query, answers) : blendTracks(answers, { rate });
      if (signal?.aborted || found.length === 0) return;
      const places = new Map(rows.slice(0, ON_SCREEN).map(({ id }, place) => [id, place]));
      const placeOf = ({ id }: MergedTrack) => places.get(id) ?? ON_SCREEN;
      const placed = found.sort((a, b) => placeOf(a) - placeOf(b));
      rows = isLine ? placed : rankByQuery(query, placed);
      onUpdate(rows, isLine && isFoundByLyrics(query, rows[0]));
    };
    const open = () => {
      if (isOpen) return;
      isOpen = true;
      isLine =
        mayBeLine(query) &&
        answers.some(({ source, tracks }) => READ_LYRICS.includes(source) && tracks.length > 0);
      show();
    };

    const respected = new Set(asked.map(({ id }) => id).filter((id) => AUTHORITY[id] === 1));
    let enough: 'all' | 'two' | 'any' = 'all';
    const openInTime = () => {
      const opinions = answers.filter(({ weight }) => weight === 1).length;
      const isEnough = enough === 'any' ? answers.length > 0 : enough === 'two' && opinions > 1;
      if (isEnough || respected.size === 0) open();
    };
    const settleFor = (less: 'two' | 'any', after: number) =>
      setTimeout(() => {
        enough = less;
        openInTime();
      }, after);
    const timers = [
      // Only two services know the words, so it is worth waiting for them.
      settleFor('two', mayBeLine(query) ? LEAD_MS * 2 : LEAD_MS),
      settleFor('any', PATIENCE_MS),
    ];
    try {
      await Promise.all(
        asked.map(async (provider) => {
          try {
            const tracks = await provider.searchTracks(query, { signal });
            answers.push({ tracks, weight: AUTHORITY[provider.id] ?? 0.3, source: provider.id });
          } catch (error) {
            if (isAbortError(error)) throw error;
            failed.push(provider.id);
            reason ??= error;
          }
          respected.delete(provider.id);
          if (isOpen) show();
          else openInTime();
        }),
      );
    } finally {
      timers.forEach(clearTimeout);
    }
    // The songs of the phone can be searched without the internet too, but if there is nothing
    // among them, it is better to say why there is nothing else.
    const isOffline = asked.every(({ id }) => id === 'local' || failed.includes(id));
    if (reason !== undefined && isOffline && rows.length === 0) throw reason;
    return { tracks: rows, isByLyrics: isLine && isFoundByLyrics(query, rows[0]) };
  }

  /**
   * Audio for a track. Pass `skipCurrent` when the previous answer did not play:
   * the next option is returned — another format, client, or service.
   */
  resolve(track: Track, quality: Quality, skipCurrent = false): Promise<ResolvedAudio> {
    const key = `${track.id}|${quality}`;
    let session = this.sessions.get(key);
    const age = session?.current ? Date.now() - session.resolvedAt : 0;
    if (!session || age > (skipCurrent ? PROVEN_AFTER_MS : FRESH_FOR_MS)) {
      session = {
        attempts: this.attempts(track, quality),
        current: null,
        resolvedAt: 0,
        pending: null,
      };
      this.remember(key, session);
    }
    if (session.pending) return session.pending;
    if (session.current && !skipCurrent) return Promise.resolve(session.current);

    const active = session;
    active.pending = this.advance(key, active).finally(() => {
      active.pending = null;
    });
    return active.pending;
  }

  forget(trackId: string): void {
    for (const key of this.sessions.keys()) {
      if (key.startsWith(`${trackId}|`)) this.sessions.delete(key);
    }
  }

  private async advance(key: string, session: Session): Promise<ResolvedAudio> {
    try {
      const next = await session.attempts.next();
      if (next.done) throw new ProviderError('unavailable', 'app', 'Track is not available anywhere');
      session.current = next.value;
      session.resolvedAt = Date.now();
      return next.value;
    } catch (error) {
      // A generator is dead after a throw; start over on the next request.
      this.sessions.delete(key);
      throw error;
    }
  }

  private remember(key: string, session: Session): void {
    this.sessions.delete(key);
    this.sessions.set(key, session);
    const oldest = this.sessions.keys().next().value;
    if (this.sessions.size > MAX_SESSIONS && oldest !== undefined) this.sessions.delete(oldest);
  }

  private async *attempts(track: Track, quality: Quality): AsyncGenerator<ResolvedAudio, void, void> {
    const tried = new Set<string>();
    const errors: unknown[] = [];

    yield* this.play(track, quality, tried, errors);

    const remembered = await this.options.memory?.get(track.id);
    if (remembered) yield* this.play(remembered, quality, tried, errors);

    const passedOver: Track[] = [];
    for (const provider of this.options.providers) {
      if (!provider.getStreams || !this.isEnabled(provider.id)) continue;
      let matches: { track: Track; score: number }[] = [];
      try {
        matches = await findMatches(provider, track, undefined, passedOver);
      } catch (error) {
        errors.push(error);
      }
      for (const match of matches) {
        for await (const audio of this.play(match.track, quality, tried, errors)) {
          await this.options.memory?.set(track.id, match.track, match.score);
          yield audio;
        }
      }
    }

    // A recording from a concert may be found nowhere. The same song of another length is better than
    // silence, but it is not remembered: next time the right one may be there.
    for (const { track: other } of bestMatches({ ...track, durationMs: 0 }, passedOver)) {
      yield* this.play(other, quality, tried, errors);
    }

    // No connection is a different problem from "this song does not exist".
    const offline = errors.find((error) => error instanceof ProviderError && error.code === 'network');
    throw offline ?? new ProviderError('unavailable', 'app', 'Track is not available anywhere');
  }

  private async *play(
    track: Track,
    quality: Quality,
    tried: Set<string>,
    errors: unknown[],
  ): AsyncGenerator<ResolvedAudio, void, void> {
    if (tried.has(track.id) || !this.isEnabled(track.source)) return;
    tried.add(track.id);
    const provider = this.options.providers.find((item) => item.id === track.source);
    if (!provider?.getStreams) return;
    try {
      for await (const stream of provider.getStreams(track, quality)) {
        yield { stream, from: track };
      }
    } catch (error) {
      errors.push(error);
    }
  }
}

/** Words in brackets longer than this say more about the song than its own name does. */
const LONG_REMARK = 24;

/** Looks a recording up on another service by artist, title and duration. The rest goes to `passedOver`. */
export async function findMatches(
  provider: IMusicProvider,
  track: Track,
  signal?: AbortSignal,
  passedOver: Track[] = [],
): Promise<{ track: Track; score: number }[]> {
  const title = track.title
    .replace(/[([](feat|ft|prod|official|with)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+(feat\.?|ft\.?)\s.*$/i, '')
    .trim();
  const mainArtist = track.artist.split(/,|&|\bfeat\.?|\bft\.?/i)[0]?.trim() ?? track.artist;
  // «(из фильма …)» leads the search to clips of the film. «(Part II)» is needed to find the right song.
  const short = title.replace(/\s*[([{][^)\]}]*[)\]}]/g, '').trim() || title;
  const names = title.length - short.length > LONG_REMARK ? [short, title] : [title, short];
  const queries = [...names.map((name) => `${mainArtist} ${name}`), `${track.artist} ${track.title}`];
  for (const query of new Set(queries)) {
    const found = await provider.searchTracks(query, { limit: 20, signal });
    const matches = bestMatches(track, found);
    if (matches.length > 0) return matches;
    passedOver.push(...found);
  }
  return [];
}
