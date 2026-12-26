import { describe, expect, it, vi } from 'vitest';

import type { Track } from '@/providers/types';
import { progressOf, type DownloadItem } from '@/store/downloads';

vi.mock('@/store/storage', () => ({ readJson: () => null, writeJson: () => undefined }));

const songs: Track[] = ['a', 'b', 'c', 'd'].map((id) => ({
  id,
  source: 'youtube',
  sourceId: id,
  title: id,
  artist: 'x',
  durationMs: 1000,
}));

const item = (status: DownloadItem['status'], percent = 0) => ({ status, percent }) as DownloadItem;

describe('progressOf', () => {
  it('says that nothing is on the phone', () => {
    expect(progressOf({}, songs)).toEqual({ stage: 'none', part: 0 });
  });

  it('counts whole songs and the parts of those that are coming', () => {
    const items = { a: item('done', 100), b: item('active', 50), c: item('queued') };
    expect(progressOf(items, songs)).toEqual({ stage: 'coming', part: 1.5 / 4 });
  });

  it('is not done while a song is missing', () => {
    const items = { a: item('done'), b: item('done'), c: item('done'), d: item('failed') };
    expect(progressOf(items, songs).stage).toBe('none');
  });

  it('does not wait for files of the phone', () => {
    const mixed = [songs[0]!, { ...songs[1]!, source: 'local' as const }];
    expect(progressOf({ a: item('done') }, mixed)).toEqual({ stage: 'done', part: 1 });
  });
});
