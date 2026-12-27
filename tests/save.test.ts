import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProviderError, type Track } from '@/providers/types';

const calls = vi.hoisted(() => ({ list: [] as string[] }));
const missing = vi.hoisted(() => vi.fn<() => Promise<{ id: string; durationMs: number }[]>>());
const find = vi.hoisted(() => vi.fn<(id: string) => Promise<null>>());
const hear = vi.hoisted(() => vi.fn<(id: string) => Promise<void>>());
vi.mock('@/db/library', () => ({ downloadsWithoutLyrics: missing }));
vi.mock('@/lib/wait', () => ({ wait: () => Promise.resolve() }));
vi.mock('@/services/lyrics', () => ({
  lyricsQuery: ({ id }: Track) => ({ queryKey: ['lyrics', id], queryFn: () => find(id), retry: false }),
}));
vi.mock('@/services/lyrics/hear', () => ({ hearWords: ({ id }: Track) => hear(id) }));
const onPhone = vi.hoisted(() => new Set<string>());
vi.mock('@/store/downloads', () => ({ isAtHand: ({ id }: Track) => onPhone.has(id) }));

const { queryClient } = await import('@/lib/queryClient');
const { saveLyricsOfDownloads } = await import('@/services/lyrics/save');

const songs = (...ids: string[]) => ids.map((id) => ({ id, durationMs: 1000 }));

describe('saveLyricsOfDownloads', () => {
  beforeEach(() => {
    calls.list = [];
    for (const id of ['a', 'b', 'c']) onPhone.add(id);
    queryClient.clear();
    vi.resetAllMocks();
    missing.mockResolvedValue([]);
    find.mockImplementation((id) => {
      calls.list.push(`find ${id}`);
      return Promise.resolve(null);
    });
    hear.mockImplementation((id) => {
      calls.list.push(`hear ${id}`);
      return Promise.resolve();
    });
  });

  it('looks after a song that has been downloaded meanwhile, and asks for nothing twice', async () => {
    missing.mockResolvedValueOnce(songs('a', 'b'));
    missing.mockResolvedValueOnce(songs('a', 'c'));
    await Promise.all([saveLyricsOfDownloads(), saveLyricsOfDownloads()]);
    expect(calls.list).toEqual(['find a', 'find b', 'find c', 'hear a', 'hear b', 'hear c']);
  });

  it('finds the words of a new song without waiting until the others have been heard', async () => {
    let finish = () => {};
    hear.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    missing.mockResolvedValueOnce(songs('a'));
    const first = saveLyricsOfDownloads();
    await vi.waitFor(() => expect(hear).toHaveBeenCalled());
    missing.mockResolvedValueOnce(songs('b'));
    await saveLyricsOfDownloads();
    expect(calls.list).toEqual(['find a', 'find b']);
    finish();
    await first;
    expect(calls.list).toEqual(['find a', 'find b', 'hear b']);
  });

  it('listens to a song only when all of it is on the phone', async () => {
    missing.mockResolvedValueOnce(songs('a', 'b'));
    onPhone.delete('a');
    await saveLyricsOfDownloads();
    expect(calls.list).toEqual(['find a', 'find b', 'hear b']);
    onPhone.add('a');
    await saveLyricsOfDownloads();
    expect(calls.list.slice(3)).toEqual(['hear a']);
  });

  it('leaves the rest for another time if there is no connection', async () => {
    missing.mockResolvedValue(songs('a', 'b'));
    find.mockRejectedValueOnce(new ProviderError('network', 'lyrics', 'offline'));
    await saveLyricsOfDownloads();
    expect(calls.list).toEqual([]);
    await saveLyricsOfDownloads();
    expect(calls.list).toEqual(['find a', 'find b', 'hear a', 'hear b']);
  });

  // The last one: it uses up what may be listened to in one run of the app.
  it('does not listen to a whole library', async () => {
    const all = Array.from({ length: 90 }, (_, index) => `song ${index}`);
    for (const id of all) onPhone.add(id);
    missing.mockResolvedValueOnce(songs(...all));
    await saveLyricsOfDownloads();
    expect(find).toHaveBeenCalledTimes(90);
    expect(hear.mock.calls.length).toBeLessThan(31);
  });
});
