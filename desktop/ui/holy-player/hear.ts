import type { HeardLines } from '../../../modules/holy-player';

import { holy } from '../bridge';
import { fileOf } from './deck';

/** As on a phone: nothing longer than ten minutes, and nothing that has hardly begun to load. */
const LONGEST_S = 600;
const ENOUGH = 300_000;
const RATE = 16_000;

interface Sound {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
  isWhole: boolean;
}

let ear: Worker | null = null;
let last: { name: string; lines: Uint8Array } | null = null;
let turn: Promise<unknown> = Promise.resolve();

async function soundOf(trackId: string): Promise<Sound | null> {
  const file = fileOf(trackId);
  if (file) {
    const bytes = await holy.ask<Uint8Array<ArrayBuffer>>('music:bytes', file);
    return { name: trackId, bytes, isWhole: true };
  }
  const sound = await holy.ask<Sound | null>('audio:join', trackId);
  return sound && (sound.isWhole || sound.bytes.length > ENOUGH) ? sound : null;
}

/** Where the lines of a song begin; see `Ear.kt`. One song at a time. */
export function hearLines(trackId: string): Promise<HeardLines | null> {
  const work = turn.then(() => listen(trackId)).catch(() => null);
  turn = work;
  return work;
}

async function listen(trackId: string): Promise<HeardLines | null> {
  const sound = await soundOf(trackId);
  if (!sound) return null;
  if (last?.name === sound.name) return { lines: last.lines, isWhole: sound.isWhole };
  const { buffer, byteOffset, byteLength } = sound.bytes;
  const context = new OfflineAudioContext(1, 1, RATE);
  const pcm = await context.decodeAudioData(buffer.slice(byteOffset, byteOffset + byteLength));
  if (pcm.duration > LONGEST_S) return null;
  const left = pcm.getChannelData(0).slice();
  const right = pcm.numberOfChannels > 1 ? pcm.getChannelData(1).slice() : null;
  ear ??= new Worker('/ear/worker.js');
  const worker = ear;
  const lines = await new Promise<Uint8Array>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<Uint8Array>) => resolve(data);
    worker.onerror = () => {
      ear = null;
      reject(new Error('It cannot be heard'));
    };
    worker.postMessage({ left, right }, right ? [left.buffer, right.buffer] : [left.buffer]);
  });
  last = { name: sound.name, lines };
  return { lines, isWhole: sound.isWhole };
}
