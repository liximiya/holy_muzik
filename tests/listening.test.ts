import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Track } from '@/providers/types';

vi.mock('holy-player', () => ({ default: {} }));

const { createListeningCounter } = await import('@/services/player/listening');

const track = (n: number, durationMs = 200_000): Track => ({
  id: `youtube:${n}`,
  source: 'youtube',
  sourceId: String(n),
  title: `Song ${n}`,
  artist: 'Artist',
  durationMs,
});
const queue = [track(1), track(2), track(3, 40_000)];
type Moment = Parameters<ReturnType<typeof createListeningCounter>>[0];
const at = (change: Partial<Moment>): Moment => ({
  queue,
  index: 0,
  isPlaying: false,
  wantsToPlay: true,
  timestamp: 0,
  status: 'ready',
  isStream: false,
  isOffered: false,
  similarFrom: null,
  ...change,
});

describe('listening counter', () => {
  let count: ReturnType<typeof createListeningCounter>;
  beforeEach(() => {
    count = createListeningCounter();
  });

  it('counts only the time when music was heard', () => {
    const playing = at({ isPlaying: true, timestamp: 1_000 });
    const paused = at({ timestamp: 21_000 });
    const resumed = at({ isPlaying: true, timestamp: 90_000 });
    expect(count(playing, at({}))).toBeNull();
    expect(count(paused, playing)).toBeNull();
    expect(count(resumed, paused)).toBeNull();
    const next = at({ index: 1, isPlaying: true, timestamp: 105_000 });
    expect(count(next, resumed)).toEqual({ track: queue[0], heardMs: 35_000, kind: 'chosen' });
  });

  it('tells about a track at the pause, because the app may be closed then, and only once', () => {
    const playing = at({ isPlaying: true, timestamp: 1_000 });
    const paused = at({ timestamp: 41_000 });
    expect(count(paused, playing)).toEqual({ track: queue[0], heardMs: 40_000, kind: 'chosen' });
    const resumed = at({ isPlaying: true, timestamp: 90_000 });
    expect(count(resumed, paused)).toBeNull();
    const next = at({ index: 1, isPlaying: true, timestamp: 150_000 });
    expect(count(next, resumed)).toBeNull();
    // The next one starts from zero.
    expect(count(at({ index: 2, timestamp: 185_000 }), next)).toEqual({
      track: queue[1],
      heardMs: 35_000,
      kind: 'chosen',
    });
  });

  it('forgets tracks skipped after a few seconds', () => {
    const playing = at({ isPlaying: true, timestamp: 1_000 });
    expect(count(at({ index: 1, timestamp: 9_000 }), playing)).toBeNull();
    // The seconds of the skipped track must not be added to the next one.
    const second = at({ index: 1, isPlaying: true, timestamp: 10_000 });
    count(second, at({ index: 1, timestamp: 9_000 }));
    expect(count(at({ index: 2, timestamp: 35_000 }), second)).toBeNull();
  });

  it('counts half of a short track as listened', () => {
    const playing = at({ index: 2, isPlaying: true, timestamp: 0 });
    const ended = at({ index: 2, status: 'ended', timestamp: 22_000 });
    expect(count(ended, playing)).toEqual({ track: queue[2], heardMs: 22_000, kind: 'chosen' });
  });

  it('notices a new queue even if the player has not reported yet', () => {
    const playing = at({ isPlaying: true, timestamp: 1_000 });
    const other = at({ queue: [track(9)], isPlaying: true, timestamp: 1_000 });
    expect(count(other, playing, 61_000)).toEqual({ track: queue[0], heardMs: 60_000, kind: 'chosen' });
  });

  it('ignores changes that do not concern the current track', () => {
    const playing = at({ isPlaying: true, timestamp: 1_000 });
    const longer = at({ queue: [...queue, track(4)], isPlaying: true, timestamp: 1_000 });
    expect(count(longer, playing, 500_000)).toBeNull();
    expect(count(at({ index: 1, timestamp: 41_000 }), longer)).toEqual({
      track: queue[0],
      heardMs: 40_000,
      kind: 'chosen',
    });
  });

  it('tells songs offered by the app from those the user has chosen', () => {
    const stream = at({ isStream: true, isPlaying: true, timestamp: 1_000 });
    expect(count(at({ isStream: true, index: 1, timestamp: 61_000 }), stream)?.kind).toBe('offered');
    const mix = at({ isOffered: true, isPlaying: true, timestamp: 1_000 });
    expect(count(at({ isOffered: true, index: 1, timestamp: 61_000 }), mix)?.kind).toBe('offered');
    const own = at({ similarFrom: 1, isPlaying: true, timestamp: 1_000 });
    expect(count(at({ similarFrom: 1, index: 1, timestamp: 61_000 }), own)?.kind).toBe('chosen');
    const similar = at({ similarFrom: 1, index: 1, isPlaying: true, timestamp: 1_000 });
    expect(count(at({ similarFrom: 1, index: 2, timestamp: 61_000 }), similar)?.kind).toBe('offered');
  });

  it('notices that an offered song was passed over', () => {
    const playing = at({ isStream: true, isPlaying: true, timestamp: 1_000 });
    const second = at({ isStream: true, index: 1, timestamp: 9_000 });
    expect(count(second, playing)).toEqual({ track: queue[0], heardMs: 8_000, kind: 'skipped' });
    // Its name was enough: the song has not even begun to sound.
    const third = at({ isStream: true, index: 2, timestamp: 11_000 });
    expect(count(third, second)).toEqual({ track: queue[1], heardMs: 0, kind: 'skipped' });
  });

  it('does not take other things for a judgement', () => {
    const stream = (change: Partial<Moment>) => at({ isStream: true, isPlaying: true, ...change });
    const second = stream({ index: 1, timestamp: 9_000 });
    count(second, stream({ timestamp: 1_000 }));
    // Several songs turned over in a row.
    expect(count(stream({ index: 2, timestamp: 9_800 }), second)).toBeNull();
    // One song back.
    expect(count(stream({ index: 1, timestamp: 19_000 }), stream({ index: 2 }))).toBeNull();
    // Another list.
    expect(count(stream({ queue: [track(9)], index: 2, timestamp: 29_000 }), second)).toBeNull();
    // The next song during a pause.
    const paused = stream({ index: 1, isPlaying: false, wantsToPlay: false, timestamp: 40_000 });
    expect(count(stream({ index: 2, timestamp: 50_000 }), paused)).toBeNull();
  });
});
