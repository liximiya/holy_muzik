import { describe, expect, it, vi } from 'vitest';

import { findMatches, SourceResolver, type MatchMemory } from '@/providers/SourceResolver';
import {
  ProviderError,
  type AudioStream,
  type IMusicProvider,
  type SourceId,
  type Track,
} from '@/providers/types';

const song = (source: SourceId, sourceId: string, over: Partial<Track> = {}): Track => ({
  id: `${source}:${sourceId}`,
  source,
  sourceId,
  title: 'Song',
  artist: 'Artist',
  durationMs: 200_000,
  ...over,
});
const stream = (url: string): AudioStream => ({
  url,
  kind: 'progressive',
  mimeType: 'audio/mp4',
  formatKey: 'x',
});

function fake(id: SourceId, found: Track[], urls: Record<string, string[]> | null): IMusicProvider {
  return {
    id,
    name: id,
    searchTracks: vi.fn(async () => found),
    ...(urls && {
      async *getStreams(track: Track) {
        for (const url of urls[track.sourceId] ?? []) yield stream(url);
        throw new ProviderError('unavailable', id, 'nothing left');
      },
    }),
  };
}
const memory = (): MatchMemory & { saved: Map<string, Track> } => {
  const saved = new Map<string, Track>();
  return {
    saved,
    get: async (id) => saved.get(id) ?? null,
    set: async (id, match) => void saved.set(id, match),
  };
};

describe('SourceResolver.resolve', () => {
  it('plays the track from its own service first', async () => {
    const resolver = new SourceResolver({ providers: [fake('youtube', [], { a: ['yt-1'] })] });
    expect((await resolver.resolve(song('youtube', 'a'), 'high')).stream.url).toBe('yt-1');
  });

  it('finds audio for a catalog-only track and remembers it', async () => {
    const youtube = fake(
      'youtube',
      [song('youtube', 'live', { title: 'Song (Live)' }), song('youtube', 'ok')],
      { ok: ['yt-ok'] },
    );
    const saved = memory();
    const providers = [youtube, fake('deezer', [], null)];
    const audio = await new SourceResolver({ providers, memory: saved }).resolve(song('deezer', '1'), 'high');
    expect(audio).toMatchObject({ stream: { url: 'yt-ok' }, from: { id: 'youtube:ok' } });
    expect(saved.saved.get('deezer:1')?.id).toBe('youtube:ok');

    await new SourceResolver({ providers, memory: saved }).resolve(song('deezer', '1'), 'high');
    expect(youtube.searchTracks).toHaveBeenCalledTimes(1);
  });

  it('walks through every option and then to the next service', async () => {
    const resolver = new SourceResolver({
      providers: [
        fake('youtube', [], { a: ['yt-1', 'yt-2'] }),
        fake('soundcloud', [song('soundcloud', 's')], { s: ['sc-1'] }),
      ],
    });
    const track = song('youtube', 'a');
    const urls = [(await resolver.resolve(track, 'high')).stream.url];
    urls.push((await resolver.resolve(track, 'high')).stream.url); // same answer until told otherwise
    urls.push((await resolver.resolve(track, 'high', true)).stream.url);
    urls.push((await resolver.resolve(track, 'high', true)).stream.url);
    expect(urls).toEqual(['yt-1', 'yt-1', 'yt-2', 'sc-1']);
    await expect(resolver.resolve(track, 'high', true)).rejects.toMatchObject({ code: 'unavailable' });
    expect((await resolver.resolve(track, 'high')).stream.url).toBe('yt-1'); // starts over
  });

  it('starts from the best stream again when a working one has expired', async () => {
    vi.useFakeTimers();
    const resolver = new SourceResolver({ providers: [fake('youtube', [], { a: ['yt-1', 'yt-2'] })] });
    await resolver.resolve(song('youtube', 'a'), 'high');
    vi.advanceTimersByTime(5 * 60_000);
    expect((await resolver.resolve(song('youtube', 'a'), 'high', true)).stream.url).toBe('yt-1');
    vi.useRealTimers();
  });

  it('shares one lookup between simultaneous requests', async () => {
    const youtube = fake('youtube', [song('youtube', 'ok')], { ok: ['yt'] });
    const resolver = new SourceResolver({ providers: [youtube, fake('deezer', [], null)] });
    await Promise.all([1, 2, 3].map(() => resolver.resolve(song('deezer', '1'), 'high')));
    expect(youtube.searchTracks).toHaveBeenCalledTimes(1);
  });

  it('plays the same song of another length if there is no better one anywhere', async () => {
    const youtube = fake(
      'youtube',
      [
        song('youtube', 'karaoke', { title: 'Song (Karaoke)' }),
        song('youtube', 'other', { title: 'Another One', durationMs: 170_000 }),
        song('youtube', 'studio', { durationMs: 170_000 }),
      ],
      { karaoke: ['no'], other: ['no'], studio: ['studio'] },
    );
    const soundcloud = fake('soundcloud', [], { right: ['right'] });
    const saved = memory();
    const options = { providers: [youtube, soundcloud], memory: saved };
    const play = () => new SourceResolver(options).resolve(song('yandex', '1'), 'high');
    expect((await play()).stream.url).toBe('studio');
    // Next time the right one is there.
    vi.mocked(soundcloud.searchTracks).mockResolvedValue([song('soundcloud', 'right')]);
    expect((await play()).stream.url).toBe('right');
    expect(saved.saved.get('yandex:1')?.id).toBe('soundcloud:right');
  });

  it('reports a missing connection as such', async () => {
    const youtube = fake('youtube', [], { a: [] });
    youtube.searchTracks = async () => {
      throw new ProviderError('network', 'youtube', 'offline');
    };
    await expect(
      new SourceResolver({ providers: [youtube] }).resolve(song('youtube', 'a'), 'high'),
    ).rejects.toMatchObject({ code: 'network' });
  });

  it('does not touch services that are switched off', async () => {
    const soundcloud = fake('soundcloud', [song('soundcloud', 's')], { s: ['sc'] });
    const resolver = new SourceResolver({
      providers: [fake('youtube', [], { a: [] }), soundcloud],
      isEnabled: (source) => source !== 'soundcloud',
    });
    await expect(resolver.resolve(song('youtube', 'a'), 'high')).rejects.toThrow();
    expect(soundcloud.searchTracks).not.toHaveBeenCalled();
  });
});

describe('SourceResolver.search', () => {
  it('shows fast answers first, merges slow ones, survives failures', async () => {
    const slow = fake('deezer', [song('deezer', '1'), song('deezer', '2', { title: 'Other' })], null);
    slow.searchTracks = async () => {
      await new Promise((done) => setTimeout(done, 15));
      return [song('deezer', '1'), song('deezer', '2', { title: 'Other' })];
    };
    const broken = fake('apple', [], null);
    broken.searchTracks = async () => {
      throw new ProviderError('http', 'apple', 'boom');
    };
    const updates: number[] = [];
    const resolver = new SourceResolver({
      providers: [fake('youtube', [song('youtube', 'a')], {}), slow, broken],
    });
    const result = await resolver.search('artist song', ['youtube', 'deezer', 'apple'], (tracks) =>
      updates.push(tracks.length),
    );
    expect(updates).toEqual([1, 2]);
    expect(result.tracks[0]?.foundOn).toEqual(['youtube', 'deezer']);
  });

  it('lets a fast but poor service wait for a better one', async () => {
    const good = fake('youtube', [], null);
    good.searchTracks = async () => {
      await new Promise((done) => setTimeout(done, 15));
      return [song('youtube', 'a')];
    };
    const updates: string[][] = [];
    const resolver = new SourceResolver({
      providers: [fake('audius', [song('audius', 'b', { title: 'Song two' })], null), good],
    });
    await resolver.search('artist song', ['youtube', 'audius'], (tracks) =>
      updates.push(tracks.map((track) => track.id)),
    );
    expect(updates).toEqual([['youtube:a', 'audius:b']]);
  });

  it('does not believe the only answer of a slow network, and keeps the shown rows in place', async () => {
    vi.useFakeTimers();
    const late = (id: SourceId, after: number, ...artists: string[]) => {
      const provider = fake(id, [], null);
      provider.searchTracks = async () => {
        await new Promise((done) => setTimeout(done, after));
        return artists.map((artist) => song(id, artist, { artist }));
      };
      return provider;
    };
    const many = ['Alpha', 'Bravo', 'Coral', 'Delta', 'Echo', 'Fox', 'Grape', 'Hotel', 'India'];
    const resolver = new SourceResolver({
      providers: [
        late('apple', 100, ...many),
        late('youtube', 1500, 'Original', 'Alpha'),
        late('yandex', 2000, 'Original', 'Second'),
      ],
    });
    const updates: string[][] = [];
    const search = resolver.search('song', ['apple', 'youtube', 'yandex'], (tracks) =>
      updates.push(tracks.map(({ artist }) => artist)),
    );
    await vi.advanceTimersByTimeAsync(1400);
    expect(updates).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(updates[0]?.slice(0, 2)).toEqual(['Alpha', 'Original']);
    await vi.runAllTimersAsync();
    await search;
    // The original is the best by now, but the finger may already be on its way to the first row.
    expect(updates[1]?.slice(0, 7)).toEqual(updates[0]?.slice(0, 7));
    expect(updates[1]?.[7]).toBe('Second');
    vi.useRealTimers();
  });

  it('trusts services that know the words when the query is a line of a song', async () => {
    const upload = song('soundcloud', '1', { title: 'is this the real life my edit', artist: 'someone' });
    const queen = song('yandex', '2', { title: 'Bohemian Rhapsody', artist: 'Queen' });
    const resolver = new SourceResolver({
      providers: [fake('soundcloud', [upload], null), fake('yandex', [queen], null)],
    });
    const search = (query: string) => resolver.search(query, ['soundcloud', 'yandex'], () => undefined);
    const line = await search('is this the real life');
    expect(line.isByLyrics).toBe(true);
    expect(line.tracks.map(({ artist }) => artist)).toEqual(['Queen', 'someone']);
    expect((await search('real life')).isByLyrics).toBe(false);
  });

  it('lifts a song by somebody the user listens to among its namesakes', async () => {
    const namesakes = ['Stranger', 'Other', 'Dear', 'Last'].map((artist) =>
      song('youtube', artist, { artist }),
    );
    const resolver = new SourceResolver({ providers: [fake('youtube', namesakes, null)] });
    const search = async (closeness?: (track: Track) => number) =>
      (await resolver.search('song', ['youtube'], () => undefined, { closeness })).tracks.map(
        ({ artist }) => artist,
      );
    expect(await search()).toEqual(['Stranger', 'Other', 'Dear', 'Last']);
    // The best known one still comes first.
    expect(await search(({ artist }) => (artist === 'Dear' ? 1.35 : 1))).toEqual([
      'Stranger',
      'Dear',
      'Other',
      'Last',
    ]);
  });

  it('says why when nobody has answered', async () => {
    const offline = fake('youtube', [], null);
    offline.searchTracks = async () => {
      throw new ProviderError('network', 'youtube', 'offline');
    };
    const ofPhone = fake('local', [], null);
    const resolver = new SourceResolver({ providers: [offline, ofPhone] });
    const search = () => resolver.search('song', ['youtube', 'local'], () => undefined);
    await expect(search()).rejects.toMatchObject({ code: 'network' });
    // A song on the phone is found without the internet too.
    ofPhone.searchTracks = async () => [song('local', 'a')];
    expect((await search()).tracks).toHaveLength(1);
  });
});

describe('findMatches', () => {
  const asked = async (title: string) => {
    const provider = fake('youtube', [], null);
    await findMatches(provider, song('yandex', 'x', { title }));
    return vi.mocked(provider.searchTracks).mock.calls.map(([query]) => query);
  };

  it('does not let a long remark lead the search astray', async () => {
    const [first] = await asked('Boss Bitch (из фильма «Хищные птицы: Потрясающая история Харли Квинн»)');
    expect(first).toBe('Artist Boss Bitch');
  });

  it('keeps a short one: it may be the only difference between two songs', async () => {
    expect(await asked('Mirrors (Part II)')).toEqual(['Artist Mirrors (Part II)', 'Artist Mirrors']);
  });
});
