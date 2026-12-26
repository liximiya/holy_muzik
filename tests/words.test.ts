import { describe, expect, it, vi } from 'vitest';

import { ProviderError, type Track } from '@/providers/types';
import { parseWords } from '@/providers/youtube/parse';
import { findWords } from '@/services/lyrics/find';
import { parseLrc, toLrc, type RawLyrics } from '@/services/lyrics/lrc';

const track: Track = {
  id: 'yandex:1',
  source: 'yandex',
  sourceId: '1',
  title: 'Измена',
  artist: 'Бьянка',
  durationMs: 206_000,
};
const timed: RawLyrics = { synced: '[00:01.000]line', plain: null, instrumental: false, isSure: true };
const doubtful: RawLyrics = { synced: '[00:07.000]line', plain: null, instrumental: false };
const untimed: RawLyrics = { synced: null, plain: 'line', instrumental: false };
const says = (answer: RawLyrics | null) => vi.fn(() => Promise.resolve(answer));
const fails = () => vi.fn(() => Promise.reject(new ProviderError('network', 'app', 'down')));
const after = (ms: number, answer: RawLyrics | null) =>
  vi.fn(() => new Promise<RawLyrics | null>((resolve) => setTimeout(resolve, ms, answer)));

describe('findWords', () => {
  it('does not trouble the second library if the first one has the lines with timestamps', async () => {
    const spare = says(timed);
    expect(await findWords(track, says(timed), spare)).toBe(timed);
    expect(spare).not.toHaveBeenCalled();
  });
  it('asks the second one when the first has nothing, only plain words, or is down', async () => {
    expect(await findWords(track, says(null), says(timed))).toBe(timed);
    expect(await findWords(track, says(untimed), says(timed))).toBe(timed);
    expect(await findWords(track, fails(), says(timed))).toBe(timed);
  });
  it('keeps the plain words if there are no timestamps anywhere', async () => {
    expect(await findWords(track, says(untimed), says(null))).toBe(untimed);
    expect(await findWords(track, says(untimed), fails())).toBe(untimed);
    expect(await findWords(track, says(null), says(untimed))).toBe(untimed);
  });
  it('asks for a second opinion about timestamps that nobody has confirmed', async () => {
    expect(await findWords(track, says(doubtful), says(timed))).toBe(timed);
    expect(await findWords(track, says(doubtful), says(untimed))).toBe(doubtful);
    expect(await findWords(track, says(doubtful), says(null))).toBe(doubtful);
    expect(await findWords(track, says(doubtful), fails())).toBe(doubtful);
  });
  it('shows doubtful timestamps if the second opinion takes too long', async () => {
    vi.useFakeTimers();
    const found = findWords(track, says(doubtful), after(9000, timed));
    await vi.advanceTimersByTimeAsync(2600);
    expect(await found).toBe(doubtful);
    vi.useRealTimers();
  });
  it('says that there are no words only if the first library has really been asked', async () => {
    expect(await findWords(track, says(null), says(null))).toBeNull();
    expect(await findWords(track, says(null), fails())).toBeNull();
    await expect(findWords(track, fails(), says(null))).rejects.toThrow('down');
  });
  it('does not wait for a slow library', async () => {
    vi.useFakeTimers();
    const found = findWords(track, after(9000, untimed), after(300, timed));
    await vi.advanceTimersByTimeAsync(2900);
    expect(await found).toBe(timed);
    vi.useRealTimers();
  });
});

describe('lyrics of YouTube Music', () => {
  const line = (lyricLine: string, from: number, to: number) => ({
    lyricLine,
    cueRange: { startTimeMilliseconds: String(from), endTimeMilliseconds: String(to) },
  });
  const page = (...timedLyricsData: unknown[]) => ({
    contents: { elementRenderer: { model: { timedLyricsModel: { lyricsData: { timedLyricsData } } } } },
  });

  it.each([
    ['marked with a note', [line('♪', 8620, 30_000)]],
    ['not marked at all', []],
  ])('turns them into LRC, with a pause where nobody sings: %s', (_, silence) => {
    const words = parseWords(page(line('Для тебя', 1780, 8620), ...silence, line('Дальше', 30_000, 34_000)));
    expect(parseLrc(toLrc(words?.lines ?? []) ?? '')).toEqual([
      { timeMs: 1780, text: 'Для тебя' },
      { timeMs: 8620, text: '' },
      { timeMs: 30_000, text: 'Дальше' },
    ]);
  });
  it('reads words without timestamps, and an empty page', () => {
    const plain = { musicDescriptionShelfRenderer: { description: { runs: [{ text: 'Раз\nДва' }] } } };
    expect(parseWords({ contents: { sectionListRenderer: { contents: [plain] } } })).toEqual({
      lines: [],
      plain: 'Раз\nДва',
    });
    expect(parseWords({ contents: { messageRenderer: {} } })).toBeNull();
    expect(toLrc([])).toBeNull();
  });
});
