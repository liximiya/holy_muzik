import type { PickedPicture } from '../../../modules/holy-player';

import { holy } from '../bridge';

/** Pictures of the user as covers of their playlists. */
const LARGEST = 1800;
const COVER = 1000;

async function save(
  source: ImageBitmap,
  from: [number, number, number, number],
  to: [number, number],
  isPicked: boolean,
) {
  const canvas = new OffscreenCanvas(...to);
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, ...from, 0, 0, ...to);
  const file = await canvas.convertToBlob({ type: 'image/jpeg', quality: isPicked ? 0.94 : 0.9 });
  return holy.ask<string>('files:savePicture', await file.arrayBuffer(), isPicked);
}

/** Answers with the address of a copy that stands upright and is not too large. */
export async function pickPicture(): Promise<PickedPicture | null> {
  const bytes = await holy.ask<Uint8Array<ArrayBuffer> | null>('files:picture');
  if (!bytes) return null;
  const picture = await createImageBitmap(new Blob([bytes]));
  const part = Math.min(1, LARGEST / Math.max(picture.width, picture.height));
  const width = Math.max(1, Math.round(picture.width * part));
  const height = Math.max(1, Math.round(picture.height * part));
  const uri = await save(picture, [0, 0, picture.width, picture.height], [width, height], true);
  return { uri, width, height };
}

export async function cropPicture(uri: string, left: number, top: number, side: number): Promise<string> {
  const picture = await createImageBitmap(await (await fetch(uri)).blob());
  const x = Math.min(picture.width - 1, Math.max(0, left));
  const y = Math.min(picture.height - 1, Math.max(0, top));
  const square = Math.min(side, picture.width - x, picture.height - y);
  const size = Math.max(1, Math.round(Math.min(COVER, square)));
  return save(picture, [x, y, square, square], [size, size], false);
}
