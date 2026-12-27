import { describe, expect, it, vi } from 'vitest';

import { ProviderError, type Track } from '@/providers/types';
import { parseWords } from '@/providers/youtube/parse';
import { findTexts, findWords, type Libraries, type Source } from '@/services/lyrics/find';
import { parseLrc, toLrc, type RawLyrics } from '@/services/lyrics/lrc';

const track: Track = {
  id: 'yandex:1',
  source: 'yandex',
  sourceId: '1',
  title: 'Измена',
  artist: 'Бьянка',
  durationMs: 206_000,
};
const timed: RawLyrics = { synced: '[00:01.000]line', plain: null, instrumental: false };
const other: RawLyrics = {
  synced: '[00:07.000]line',
  plain: null,
  instrumental: false,
  others: [{ synced: '[00:09.000]line' }],
};
const untimed: RawLyrics = { synced: null, plain: 'line', instrumental: false };
const silent: RawLyrics = { synced: null, plain: null, instrumental: true };
const says = (answer: RawLyrics | null) => vi.fn(() => Promise.resolve(answer));
const fails = () => vi.fn(() => Promise.reject(new ProviderError('network', 'app', 'down')));
const after = (ms: number, answer: RawLyrics | null) =>
  vi.fn(() => new Promise<RawLyrics | null>((resolve) => setTimeout(resolve, ms, answer)));
const names = ['youtube', 'lrclib', 'netease'] as const;
const all = (...sources: Source[]): Libraries => sources.map((source, index) => [names[index]!, source]);
const find = (...sources: Source[]) => findWords(track, all(...sources));

describe('findWords', () => {
  it('troubles nobody else if the first library has the lines with timestamps', async () => {
    const [second, third] = [says(other), says(other)];
    expect(await find(says(timed), second, third)).toEqual({ ...timed, library: 'youtube' });
    expect(second).not.toHaveBeenCalled();
    expect(third).not.toHaveBeenCalled();
  });
  it('asks the next one when those before it have nothing, only plain words, or are down', async () => {
    const third = says(other);
    expect(await find(says(null), says(timed), third)).toEqual({ ...timed, library: 'lrclib' });
    expect(await find(says(untimed), says(timed), third)).toEqual({ ...timed, library: 'lrclib' });
    expect(await find(fails(), says(timed), third)).toEqual({ ...timed, library: 'lrclib' });
    expect(third).not.toHaveBeenCalled();
    expect(await find(says(untimed), fails(), third)).toEqual({ ...other, library: 'netease' });
  });
  it('keeps the plain words if there are no timestamps anywhere', async () => {
    expect(await find(says(untimed), says(null), says(null))).toEqual({ ...untimed, library: 'youtube' });
    expect(await find(says(null), says(untimed), fails())).toEqual({ ...untimed, library: 'lrclib' });
  });
  it('believes that nobody sings only if nobody knows any words', async () => {
    expect(await find(says(null), says(silent), says(null))).toEqual({ ...silent, library: 'lrclib' });
    expect(await find(says(untimed), says(silent), says(null))).toEqual({ ...untimed, library: 'youtube' });
  });
  it('says that there are no words only if every library has really been asked', async () => {
    expect(await find(says(null), says(null), says(null))).toBeNull();
    await expect(find(fails(), says(null), says(null))).rejects.toThrow('down');
    await expect(find(says(null), says(null), fails())).rejects.toThrow('down');
  });
  it('does not wait for a slow library', async () => {
    vi.useFakeTimers();
    const found = find(after(9000, untimed), after(300, timed), says(null));
    await vi.advanceTimersByTimeAsync(2900);
    expect(await found).toEqual({ ...timed, library: 'lrclib' });
    vi.useRealTimers();
  });
});

describe('findTexts', () => {
  it('collects everything with timestamps from the libraries that have not been asked yet', async () => {
    const first = says(timed);
    expect(await findTexts(track, all(first, says(other), fails()), 'youtube')).toEqual([
      { library: 'lrclib', synced: other.synced },
      { library: 'lrclib', synced: '[00:09.000]line' },
    ]);
    expect(first).not.toHaveBeenCalled();
    expect(await findTexts(track, all(says(untimed), says(null), says(timed)), undefined)).toEqual([
      { library: 'netease', synced: timed.synced },
    ]);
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
