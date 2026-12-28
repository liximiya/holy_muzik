import type { ArtworkLook } from '../../../modules/holy-player';

import { holy } from '../bridge';
import { readJson, writeJson } from '../storage';

/** Colours of a cover: the same sums as in `Artwork.kt`, so a song looks the same on a phone and here. */
const KEY = 'pc.looks';
const MOST = 400;
const MESH = 8;
/** White words on anything darker than this have a contrast of 4.5. */
const LIMIT = 0.165;
const HUES = 36;
const HUE_STEP = 360 / HUES;
/** Fewer votes than this mean that the cover is black and white. */
const COLORLESS = 0.0016;

type Rgb = [number, number, number];
type Hsl = [number, number, number];

const known = new Map(readJson<[string, ArtworkLook][]>(KEY) ?? []);
const coming = new Map<string, Promise<ArtworkLook>>();

export async function analyse(url: string): Promise<ArtworkLook> {
  const saved = known.get(url);
  if (saved) return saved;
  let work = coming.get(url);
  if (!work) {
    work = picture(url)
      .then((cover) => {
        const look = lookOf(cover);
        known.set(url, look);
        if (known.size > MOST) [...known.keys()].slice(0, MOST / 2).forEach((old) => known.delete(old));
        writeJson(KEY, [...known]);
        return look;
      })
      .finally(() => coming.delete(url));
    coming.set(url, work);
  }
  return work;
}

/** A picture whose points may be read, whoever it comes from. */
export async function picture(url: string): Promise<ImageBitmap> {
  if (!/^https?:/.test(url)) return createImageBitmap(await (await fetch(url)).blob());
  return createImageBitmap(new Blob([await holy.ask<ArrayBuffer>('http:bytes', url)]));
}

/** `side`×`side` averages: the same for a small copy of a cover and for a large one. */
function sample(cover: ImageBitmap, side: number): Rgb[] {
  const wide = Math.max(side, Math.min(cover.width, side * 4));
  const high = Math.max(side, Math.min(cover.height, side * 4));
  const canvas = new OffscreenCanvas(wide, high);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(cover, 0, 0, wide, high);
  const { data } = context.getImageData(0, 0, wide, high);
  const sums = Array.from({ length: side * side }, () => [0, 0, 0, 0]);
  for (let y = 0; y < high; y++) {
    const start = Math.floor((y * side) / high) * side;
    for (let x = 0; x < wide; x++) {
      const sum = sums[start + Math.floor((x * side) / wide)]!;
      const at = (y * wide + x) * 4;
      sum[0]! += data[at]!;
      sum[1]! += data[at + 1]!;
      sum[2]! += data[at + 2]!;
      sum[3]!++;
    }
  }
  return sums.map(([red, green, blue, count]) => [red! / count!, green! / count!, blue! / count!]);
}

function toHsl([red, green, blue]: Rgb): Hsl {
  const [r, g, b] = [red / 255, green / 255, blue / 255];
  const most = Math.max(r, g, b);
  const least = Math.min(r, g, b);
  const lightness = (most + least) / 2;
  const range = most - least;
  if (range === 0) return [0, 0, lightness];
  const hue = most === r ? ((g - b) / range) % 6 : most === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return [(hue * 60 + 360) % 360, Math.min(1, range / (1 - Math.abs(2 * lightness - 1))), lightness];
}

function toRgb([hue, saturation, lightness]: Hsl): Rgb {
  const range = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const channel = (from: number) => {
    const k = (from + hue / 60) % 6;
    return Math.round(255 * (lightness + range / 2 - range * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [channel(5), channel(3), channel(1)];
}

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((value) => {
    const part = value / 255;
    return part < 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const hex = (color: Rgb) =>
  color
    .map((value) =>
      Math.min(255, Math.max(0, Math.trunc(value)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase();

function lookOf(cover: ImageBitmap): ArtworkLook {
  const [hue, saturation] = mainColor(sample(cover, 48));
  const shade = (much: number, lightness: number) => `#${hex(toRgb([hue, much, lightness]))}`;
  return {
    mesh: mesh(cover),
    accent: shade(Math.min(saturation, 0.8), 0.78),
    glow: shade(Math.min(saturation, 0.7), 0.45),
    // A black-and-white cover is lit with a warm white light.
    halo: saturation === 0 ? '#FFE2BE' : shade(Math.min(saturation + 0.3, 0.95), 0.66),
    surface: shade(Math.min(saturation, 0.42), 0.16),
  };
}

/** The colour of the light a disc with this cover throws around itself. */
export const haloOf = (cover: ImageBitmap) => lookOf(cover).halo;

/** Every point votes for its hue, and the vivid ones count for much more than the pale ones. */
function mainColor(points: Rgb[]): [number, number] {
  const hsl = points.map(toHsl);
  const votes = hsl.map(([, saturation, lightness]) => (saturation * (1 - Math.abs(2 * lightness - 1))) ** 2);
  const wheel = new Array<number>(HUES).fill(0);
  votes.forEach((vote, at) => {
    const place = hsl[at]![0] / HUE_STEP;
    const next = place - Math.floor(place);
    wheel[Math.floor(place) % HUES]! += vote * (1 - next);
    wheel[(Math.floor(place) + 1) % HUES]! += vote * next;
  });
  const around = wheel.map((_, at) =>
    [-2, -1, 0, 1, 2].reduce(
      (sum, step) => sum + (3 - Math.abs(step)) * wheel[(at + step + HUES) % HUES]!,
      0,
    ),
  );
  const best = HUE_STEP * around.indexOf(Math.max(...around));
  let weight = 0;
  let turn = 0;
  let saturation = 0;
  votes.forEach((vote, at) => {
    const distance = ((hsl[at]![0] - best + 540) % 360) - 180;
    if (Math.abs(distance) > 25) return;
    weight += vote;
    turn += distance * vote;
    saturation += hsl[at]![1] * vote;
  });
  if (weight / votes.length < COLORLESS) return [0, 0];
  return [(best + turn / weight + 360) % 360, saturation / weight];
}

/** The cover melted into a few large spots, dimmed as far as white words need it. */
function mesh(cover: ImageBitmap): string {
  const fine = MESH * 6;
  const points = sample(cover, fine);
  const spots = Array.from({ length: MESH * MESH }, (_, spot): Rgb => {
    const sum: Rgb = [0, 0, 0];
    let weight = 0;
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 6; x++) {
        const point = points[(Math.floor(spot / MESH) * 6 + y) * fine + (spot % MESH) * 6 + x]!;
        const [, saturation, lightness] = toHsl(point);
        const vote = 0.06 + saturation * saturation * (1 - Math.abs(2 * lightness - 1));
        sum[0] += point[0] * vote;
        sum[1] += point[1] * vote;
        sum[2] += point[2] * vote;
        weight += vote;
      }
    }
    return [sum[0] / weight, sum[1] / weight, sum[2] / weight];
  });
  const brightest = Math.max(...spots.map(luminance));
  const lift = Math.min(3.2, Math.max(1, LIMIT / Math.max(brightest, 0.001)));
  return spots
    .map((spot) => {
      const [hue, saturation, lightness] = toHsl(spot);
      const vivid = toRgb([
        hue,
        saturation > 0.06 ? Math.min(0.96, saturation * 1.3 + 0.06) : saturation,
        lightness,
      ]);
      const light = luminance(vivid);
      // Luminance is linear, the numbers of a colour are not.
      const change = (Math.min(LIMIT, light * lift) / Math.max(light, 0.0005)) ** (1 / 2.2);
      return hex([vivid[0] * change, vivid[1] * change, vivid[2] * change]);
    })
    .join('');
}
