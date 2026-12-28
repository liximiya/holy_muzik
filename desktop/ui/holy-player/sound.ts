import { readJson, writeJson } from '../storage';

/** The way of the sound from the two decks to the loudspeaker, and everything that listens in on it. */
export const BANDS = [60, 170, 350, 1000, 3500, 10000, 14000] as const;

/** The loudest hit of the last seconds counts as one; it is forgotten in about four seconds. */
const FADE_OF_PEAK = 0.995;
/** Quieter than this is silence, not a quiet song. */
const SILENCE = 0.012;
const SLOT_MS = 20;

export interface Equalizer {
  isOn: boolean;
  /** Decibels, one for each of `BANDS`. */
  gains: number[];
}

let equalizer: Equalizer = readJson<Equalizer>('pc.equalizer') ?? { isOn: false, gains: BANDS.map(() => 0) };
let graph: ReturnType<typeof build> | null = null;
let loudness = 1;

function build() {
  const context = new AudioContext({ latencyHint: 'playback' });
  const input = context.createGain();
  const filters = BANDS.map((hz, index) => {
    const filter = context.createBiquadFilter();
    filter.type = index === 0 ? 'lowshelf' : index === BANDS.length - 1 ? 'highshelf' : 'peaking';
    filter.frequency.value = hz;
    filter.Q.value = 0.9;
    return filter;
  });
  /** What the equalizer adds must not cut off the tops of the sound. */
  const room = context.createGain();
  const volume = context.createGain();
  volume.gain.value = loudness;
  [...filters, room, volume].reduce<AudioNode>((from, to) => from.connect(to), input);
  volume.connect(context.destination);

  const bass = context.createBiquadFilter();
  bass.type = 'lowpass';
  bass.frequency.value = 150;
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  input.connect(bass).connect(analyser);
  return { context, input, filters, room, volume, analyser, samples: new Float32Array(analyser.fftSize) };
}

function sound() {
  if (!graph) {
    graph = build();
    applyEqualizer();
  }
  return graph;
}

/** Leads the sound of an element here. The answer sets how loud this song is. */
export function plug(element: HTMLAudioElement): GainNode {
  const { context, input } = sound();
  const gain = context.createGain();
  context.createMediaElementSource(element).connect(gain).connect(input);
  return gain;
}

export function wakeSound(): void {
  const { context } = sound();
  if (context.state !== 'running') void context.resume();
}

/** 0…1 of the whole output: the volume of the app, and the sleep timer that lets it fade. */
export function setLoudness(value: number): void {
  loudness = value;
  if (graph) graph.volume.gain.setTargetAtTime(value, graph.context.currentTime, 0.02);
}

export const getEqualizer = () => equalizer;

export function setEqualizer(next: Equalizer): void {
  equalizer = next;
  writeJson('pc.equalizer', next);
  applyEqualizer();
}

function applyEqualizer() {
  if (!graph) return;
  const { filters, room, context } = graph;
  const gains = equalizer.isOn ? equalizer.gains : BANDS.map(() => 0);
  filters.forEach((filter, index) =>
    filter.gain.setTargetAtTime(gains[index] ?? 0, context.currentTime, 0.03),
  );
  room.gain.setTargetAtTime(10 ** (-Math.max(0, ...gains) / 20), context.currentTime, 0.03);
}

let peak = SILENCE;
let measuredAt = 0;
let level = 0;

/** 0…1, how hard the bass hits now. */
export function pulse(): number {
  if (!graph || graph.context.state !== 'running') return 0;
  const now = performance.now();
  if (now - measuredAt < SLOT_MS * 0.6) return level;
  const passed = Math.min(50, (now - measuredAt) / SLOT_MS);
  measuredAt = now;
  const { analyser, samples } = graph;
  analyser.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  const loud = Math.sqrt(sum / samples.length);
  peak = Math.max(loud, peak * FADE_OF_PEAK ** passed, SILENCE);
  const part = loud / peak;
  level = loud < SILENCE / 4 ? 0 : part * Math.sqrt(part);
  return level;
}
