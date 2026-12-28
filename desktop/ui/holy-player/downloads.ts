import type { DownloadInfo, NativeStream, PlayerTrack } from '../../../modules/holy-player';

import { holy } from '../bridge';
import { readJson, writeJson } from '../storage';
import { emit } from './events';
import { askForStream, markFailed, ResolveError } from './resolve';

/** Songs kept for listening without the internet. */
const AT_ONCE = 2;
const TRIES = 4;
const KEY = 'pc.downloads';

interface Item {
  track: PlayerTrack;
  status: 'queued' | 'active' | 'done' | 'failed';
  percent?: number;
  bytes?: number;
  cover?: string | null;
}

const items = new Map(Object.entries(readJson<Record<string, Item>>(KEY) ?? {}));
// What was being loaded when the app was closed begins again.
for (const item of items.values()) if (item.status === 'active') item.status = 'queued';

/** By `cacheKey`: whose sound is coming now. */
const coming = new Map<string, string>();
let running = 0;

let saving: ReturnType<typeof setTimeout> | undefined;
function save() {
  clearTimeout(saving);
  saving = setTimeout(() => writeJson(KEY, Object.fromEntries(items)), 300);
}

const info = (id: string, { status, percent, bytes, cover }: Item): DownloadInfo => ({
  id,
  status,
  percent,
  bytes,
  cover,
});

function change(id: string, news: Partial<Item>) {
  const item = items.get(id);
  if (!item) return;
  Object.assign(item, news);
  save();
  emit('onDownloads', { items: [info(id, item)] });
}

holy.on('audio:filled', (key: string, part: number, bytes: number) => {
  const id = coming.get(key);
  if (id) change(id, { percent: part * 100, bytes });
});

function goOn() {
  if (!navigator.onLine) return;
  for (const [id, item] of items) {
    if (running >= AT_ONCE) return;
    if (item.status !== 'queued') continue;
    running++;
    change(id, { status: 'active', percent: 0 });
    void load(id, item).finally(() => {
      running--;
      goOn();
    });
  }
}
window.addEventListener('online', () => setTimeout(goOn, 1000));

async function load(id: string, item: Item) {
  // It may be taken back while it is on its way, and even asked for once more.
  const isWanted = () => items.get(id) === item;
  void saveCover(id, item.track.cover);
  for (let attempt = 1; isWanted(); attempt++) {
    let stream: NativeStream | undefined;
    try {
      stream = await askForStream(item.track, 'download');
      if (!isWanted()) return;
      const { key } = await holy.ask<{ key: string }>('audio:open', { ...stream, isMain: false });
      coming.set(key, id);
      const bytes = await holy.ask<number>('audio:fill', key);
      if (!isWanted()) return void holy.ask('audio:drop', [id]);
      if (!(await holy.ask<boolean>('audio:keep', key))) throw new Error('It is not whole');
      return change(id, { status: 'done', percent: 100, bytes });
    } catch (error) {
      if (!isWanted()) return;
      if (!navigator.onLine) return change(id, { status: 'queued', percent: 0 });
      const isNowhere = error instanceof ResolveError && error.code !== 'network';
      if (isNowhere || attempt >= TRIES) return change(id, { status: 'failed' });
      if (stream) markFailed(id);
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    } finally {
      if (stream) coming.delete(stream.cacheKey);
    }
  }
}

async function saveCover(id: string, url: string | undefined) {
  if (!url) return;
  const cover = await holy.ask<string | null>('files:saveCover', id, url).catch(() => null);
  if (cover) change(id, { cover });
}

export function addCover(id: string, url: string): void {
  if (items.has(id) && !items.get(id)?.cover) void saveCover(id, url);
}

export function download(tracks: PlayerTrack[]): void {
  for (const track of tracks) {
    const known = items.get(track.id)?.status;
    if (known === 'done' || known === 'active') continue;
    items.set(track.id, { track, status: 'queued', percent: 0 });
  }
  save();
  goOn();
}

/** The song has come from the phone, with its file and its cover. */
export function adopt(id: string, news: string): void {
  const { bytes, cover, about } = JSON.parse(news) as { bytes: number; cover: string | null; about: string };
  items.set(id, {
    track: { ...(JSON.parse(about) as PlayerTrack), id },
    status: 'done',
    percent: 100,
    bytes,
    cover,
  });
  save();
}

export async function forget(ids: string[]): Promise<void> {
  const gone = ids.filter((id) => items.delete(id));
  save();
  for (const [key, id] of coming) if (gone.includes(id)) holy.tell('audio:rest', key);
  await Promise.all([holy.ask('audio:drop', gone), holy.ask('files:forgetCovers', gone)]);
  if (gone.length > 0) emit('onDownloads', { items: gone.map((id) => ({ id, status: 'removed' })) });
}

export function list(): DownloadInfo[] {
  goOn();
  return [...items].map(([id, item]) => info(id, item));
}
