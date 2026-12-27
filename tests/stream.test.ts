import { describe, expect, it } from 'vitest';

import { luckOf } from '@/lib/random';
import { artistKey } from '@/providers/matching';
import type { Track } from '@/providers/types';
import { composeStream, type Reaction } from '@/services/taste/compose';
import type { Found } from '@/services/taste/engine';
import type { Pool } from '@/services/taste/pool';

const NOW = new Date(2026, 11, 23, 20).getTime();

const song = (artist: string, title: string): Track => ({
  id: `yandex:${artist}/${title}`,
  source: 'yandex',
  sourceId: `${artist}/${title}`,
  artist,
  title,
  durationMs: 200_000,
});
const range = (count: number) => Array.from({ length: count }, (_, i) => i);

/** Two kinds of music: ten artists the user loves in each, and thirty they have not heard yet. */
function poolFor(kinds: readonly string[]): Pool {
  const own = (kind: string) =>
    range(40).map((i) => ({
      track: song(`${kind} star ${i % 10}`, `${kind} loved ${i}`),
      care: 2,
      last: null,
    }));
  const found = (kind: string, circle: number) =>
    range(60).map((i): Found => {
      const track = song(`${kind} new ${i % 30}`, `${kind} fresh ${i}`);
      return {
        track,
        artist: artistKey(track.artist),
        name: track.title.toLowerCase(),
        circle,
        score: 1 - i / 100,
        isNewArtist: true,
      };
    });
  const places = kinds.flatMap((kind, circle) => [
    ...range(10).map((i) => [artistKey(`${kind} star ${i}`), circle] as const),
    ...range(30).map((i) => [artistKey(`${kind} new ${i}`), circle] as const),
  ]);
  return {
    circles: kinds.map((kind, circle) => ({ weight: 1, own: own(kind), found: found(kind, circle) })),
    places: Object.fromEntries(places),
  };
}

const POOL = poolFor(['rock', 'rap']);
const isOwn = ({ title }: Track) => title.includes('loved');
const isRock = ({ artist }: Track) => artist.startsWith('rock');

/** An evening with the stream: batch after batch. */
function evening(
  batches: number,
  {
    reactions = [],
    rate = () => 1,
    pool = POOL,
    luck = 'x',
  }: {
    reactions?: Reaction[];
    rate?: (track: Track, artist: string) => number;
    pool?: Pool;
    luck?: string;
  } = {},
): Track[] {
  const random = luckOf(luck);
  const played: Track[] = [];
  for (let i = 0; i < batches; i++) {
    played.push(...composeStream(pool, { played, reactions, rate, random, now: NOW }));
  }
  return played;
}

describe('the stream', () => {
  it('begins with something familiar and goes on mostly with what is new', () => {
    for (const luck of ['a', 'b', 'c']) {
      const songs = evening(3, { luck });
      expect(songs).toHaveLength(36);
      expect(isOwn(songs[0]!)).toBe(true);
      const own = songs.filter(isOwn).length;
      expect(own).toBeGreaterThanOrEqual(10);
      expect(own).toBeLessThanOrEqual(16);
    }
  });

  it('never plays a song twice, nor an artist twice in a row', () => {
    const songs = evening(6);
    expect(new Set(songs.map(({ id }) => id)).size).toBe(songs.length);
    songs.forEach(({ artist }, i) =>
      expect(songs.slice(Math.max(0, i - 4), i).map((other) => other.artist)).not.toContain(artist),
    );
  });

  it('flows: the next song is mostly of the same kind, but both kinds have their time', () => {
    const songs = evening(6);
    const changes = songs.filter((track, i) => i > 0 && isRock(track) !== isRock(songs[i - 1]!)).length;
    expect(changes / songs.length).toBeLessThan(0.42);
    const rock = songs.filter(isRock).length / songs.length;
    expect(rock).toBeGreaterThan(0.25);
    expect(rock).toBeLessThan(0.75);
  });

  const share = (reactions: Reaction[]) => {
    const songs = range(8).flatMap((i) => evening(2, { reactions, luck: `luck ${i}` }));
    return songs.filter(isRock).length / songs.length;
  };
  const about = (kind: Reaction['kind'], times: number, agoMs = 60_000): Reaction[] =>
    range(times).map((i) => ({ artist: artistKey(`rock new ${i}`), kind, agoMs }));

  it('turns away from what is switched off and towards what is liked', () => {
    const usual = share([]);
    expect(share(about('skipped', 4))).toBeLessThan(usual - 0.12);
    expect(share(about('liked', 3))).toBeGreaterThan(usual + 0.12);
    // Three hours later it is nearly forgotten.
    expect(share(about('skipped', 4, 4 * 60 * 60_000))).toBeGreaterThan(share(about('skipped', 4)));
  });

  it('leaves out what is refused', () => {
    const refused = artistKey('rap new 1');
    const songs = evening(6, { rate: (_, artist) => (artist === refused ? 0 : 1) });
    expect(songs.map(({ artist }) => artist)).not.toContain('rap new 1');
  });

  it('manages with only two artists, and stops when there is nothing left', () => {
    const own = range(20).map((i) => ({
      track: song(`star ${i % 2}`, `loved number ${i}`),
      care: 1,
      last: null,
    }));
    const pool: Pool = { circles: [{ weight: 1, own, found: [] }], places: {} };
    const songs = evening(4, { pool });
    expect(new Set(songs.map(({ id }) => id)).size).toBe(20);
    songs.slice(0, 16).forEach(({ artist }, i) => i > 0 && expect(artist).not.toBe(songs[i - 1]!.artist));
  });
});
