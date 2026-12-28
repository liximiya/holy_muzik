import type { NativeStream, PlayerTrack } from '../../../modules/holy-player';
import type HlsPlayer from 'hls.js';

import { holy } from '../bridge';
import { findStream, hasFailed } from './resolve';
import { plug, wakeSound } from './sound';

/** What the window answers about a song that can be opened. */
export interface Opened {
  key: string;
  kind: NativeStream['kind'];
  address: string;
  gain: number;
  isWhole: boolean;
  bytes: number;
}

const LOCAL = 'local:';

/** The number of a file of this computer, if the track is one. */
export const fileOf = (trackId: string) => (trackId.startsWith(LOCAL) ? trackId.slice(LOCAL.length) : null);

/** The sound did not play. `status` is what the server has said, if it was the server. */
export class DeckError extends Error {
  constructor(readonly status: number) {
    super(`The sound did not play (${status})`);
  }
}

/** One of the two players: while a song is heard on one, the next is made ready on the other. */
export class Deck {
  readonly audio = new Audio();
  /** What lies on it, or is on its way to it. */
  track: PlayerTrack | null = null;
  key: string | null = null;
  gain = 1;
  isReady = false;
  private readonly output: GainNode;
  private hls: HlsPlayer | null = null;
  private round = 0;
  private refusal = 0;

  constructor(private readonly onFailure: (deck: Deck, error: Error) => void) {
    this.audio.crossOrigin = 'anonymous';
    this.audio.preload = 'auto';
    this.output = plug(this.audio);
    this.audio.addEventListener('error', () => {
      if (this.track && this.audio.src) this.fail(new DeckError(this.refusal));
    });
    holy.on('audio:failed', (key: string, status: number) => {
      if (key === this.key) this.refusal = status;
    });
  }

  setGain(isLevelling: boolean) {
    this.output.gain.value = isLevelling ? this.gain : 1;
  }

  /** Finds the sound of a track and opens it at a place. */
  async load(track: PlayerTrack, positionMs = 0): Promise<boolean> {
    this.clear();
    const round = this.round;
    this.track = track;
    try {
      const { key, kind, address, gain } = await this.find(track);
      if (round !== this.round) return false;
      this.key = key;
      this.gain = gain;
      if (kind === 'hls') await this.openList(address, round);
      else this.audio.src = address;
      if (round !== this.round) return false;
      if (positionMs > 0) this.audio.currentTime = positionMs / 1000;
      this.isReady = true;
      return true;
    } catch (error) {
      if (round === this.round) this.fail(error as Error);
      return false;
    }
  }

  private async find(track: PlayerTrack): Promise<Opened> {
    if (!hasFailed(track.id)) {
      const file = fileOf(track.id);
      if (file && (await holy.ask<boolean>('music:has', file))) {
        const address = `holy-file://music/${file}`;
        return { key: track.id, kind: 'progressive', address, gain: 1, isWhole: true, bytes: 0 };
      }
      const known = await holy.ask<Opened | null>('audio:find', track.id);
      if (known) return known;
    }
    const stream = await findStream(track);
    return holy.ask<Opened>('audio:open', stream);
  }

  private async openList(address: string, round: number) {
    const { default: Hls } = await import('hls.js');
    if (round !== this.round) return;
    const hls = new Hls({ enableWorker: false, maxBufferLength: 120, maxMaxBufferLength: 240 });
    this.hls = hls;
    hls.on(Hls.Events.ERROR, (_, { fatal }) => {
      if (fatal && round === this.round) this.fail(new DeckError(this.refusal));
    });
    hls.loadSource(address);
    hls.attachMedia(this.audio);
  }

  private fail(error: Error) {
    this.isReady = false;
    this.onFailure(this, error);
  }

  play() {
    wakeSound();
    // It is refused if the song is changed in the same moment, and that is no failure.
    this.audio.play().catch(() => undefined);
  }

  clear() {
    this.round++;
    this.track = null;
    this.key = null;
    this.isReady = false;
    this.refusal = 0;
    this.hls?.destroy();
    this.hls = null;
    this.audio.pause();
    if (this.audio.src) {
      this.audio.removeAttribute('src');
      this.audio.load();
    }
  }
}
