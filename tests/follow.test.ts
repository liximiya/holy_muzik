import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Track } from '@/providers/types';
import type { Heard } from '@/services/lyrics/hear';
import type { RawLyrics } from '@/services/lyrics/lrc';

const hearWords = vi.hoisted(() => vi.fn<(track: Track, soundMs: number) => Promise<Heard>>());
const sendWords = vi.hoisted(() => vi.fn<(track: Track, words: RawLyrics | null) => Promise<void>>());
vi.mock('holy-player', () => ({ default: {} }));
vi.mock('@/db/client', () => ({}));
vi.mock('@/services/lyrics/libraries', () => ({ LIBRARIES: [] }));
vi.mock('@/lib/wait', () => ({ wait: () => Promise.resolve() }));
vi.mock('@/services/widgets', () => ({ sendWords }));
vi.mock('@/services/lyrics/hear', () => ({ hearWords }));

const { queryClient } = await import('@/lib/queryClient');
const { lyricsQuery } = await import('@/services/lyrics');
const { followLyrics } = await import('@/services/lyrics/follow');
const { usePlayer } = await import('@/store/player');

const song = (n: number): Track => ({
  id: `deezer:${n}`,
  source: 'deezer',
  sourceId: String(n),
  title: `Song ${n}`,
  artist: 'Artist',
  durationMs: 200_000,
});
const [first, second, third] = [song(1), song(2), song(3)];
const words = (synced: string): RawLyrics => ({ synced, plain: null, instrumental: false });
const later: Heard = { moved: null, isDone: false };
const done: Heard = { moved: null, isDone: true };
const heard = () => hearWords.mock.calls.map(([track, soundMs]) => [track.id, soundMs]);

followLyrics();

describe('followLyrics', () => {
  beforeEach(() => {
    usePlayer.setState({ isPlaying: false, durationMs: 0 });
    vi.resetAllMocks();
    sendWords.mockResolvedValue();
    queryClient.clear();
    for (const track of [first, second, third]) {
      queryClient.setQueryData(lyricsQuery(track).queryKey, words(`[00:01.00]${track.title}`));
      queryClient.setQueryData(lyricsQuery(track, 230_000).queryKey, words(`[00:09.00]${track.title}`));
    }
  });

  it('gives the words to the widgets, moves them to the voice and goes on to the next song', async () => {
    const moved = words('[00:01.30]Song 1');
    hearWords.mockResolvedValue(done);
    hearWords.mockResolvedValueOnce(later).mockResolvedValueOnce({ moved, isDone: false });
    usePlayer.setState({ queue: [first, second], index: 0, isPlaying: true });
    await vi.waitFor(() => expect(hearWords).toHaveBeenCalledTimes(4));
    expect(heard().map(([id]) => id)).toEqual([first.id, first.id, first.id, second.id]);
    // The widgets show the song that is playing, not the next one.
    expect(sendWords.mock.calls).toEqual([
      [first, words('[00:01.00]Song 1')],
      [first, moved],
    ]);
  });

  it('begins again when the player finds out how long the sound is', async () => {
    hearWords.mockResolvedValue(done);
    usePlayer.setState({ queue: [second], index: 0, isPlaying: true });
    usePlayer.setState({ durationMs: 230_000 });
    await vi.waitFor(() => expect(hearWords).toHaveBeenCalled());
    expect(heard()).toEqual([[second.id, 230_000]]);
    expect(sendWords.mock.lastCall).toEqual([second, words('[00:09.00]Song 2')]);
  });

  it('leaves a song alone as soon as another one plays', async () => {
    let answer = (_: Heard) => {};
    hearWords.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    hearWords.mockResolvedValue(done);
    usePlayer.setState({ queue: [first, third], index: 0, isPlaying: true });
    await vi.waitFor(() => expect(hearWords).toHaveBeenCalledTimes(1));
    usePlayer.setState({ index: 1 });
    answer({ moved: words('[00:01.30]Song 1'), isDone: false });
    await vi.waitFor(() => expect(hearWords).toHaveBeenCalledTimes(2));
    expect(heard()[1]).toEqual([third.id, 200_000]);
    expect(sendWords.mock.lastCall?.[0]).toEqual(third);
  });
});
