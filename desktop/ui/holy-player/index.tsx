import '../start';

import type { DeviceInfo, NativeHttpInit, NativeStream, PlayerTrack } from '../../../modules/holy-player';

import { holy } from '../bridge';
import { leaveIntro, setIntro } from '../intro';
import { analyse } from './artwork';
import * as downloads from './downloads';
import * as engine from './engine';
import { addListener, emit } from './events';
import { hearLines } from './hear';
import { cropPicture, pickPicture } from './pictures';
import { rise, sink } from './press';
import { rejectStream, resolveStream } from './resolve';

export type * from '../../../modules/holy-player';
export { AuraView } from './aura';
export { BarsView } from './bars';
export { HaloView, OrbitView } from './halo';
export {
  AppearView,
  ArrowsView,
  CoverView,
  CurtainView,
  EdgeView,
  GlassTargetView,
  GlassView,
  MeltView,
  PartView,
  PictureView,
  RevealView,
  SignView,
  WebPageView,
  ZoneView,
} from './views';

export const FIRST = 'first';

const { ramMb, cores, version } = holy.askAtOnce<{ ramMb: number; cores: number; version: string }>(
  'system:device',
);

const device: DeviceInfo = {
  id: 'pc',
  version,
  sdk: 36,
  ramMb,
  isLowRam: false,
  cores,
  isPowerSaving: false,
  allowsBlur: true,
  isTv: false,
  processors: ['windows'],
};

const tracks = (text: string) => JSON.parse(text) as PlayerTrack[];

let isShown = false;
/** What was opened with the app before anybody listened. */
let shared: string | null = null;
holy.on('open:text', (text: string) => {
  shared = text;
  emit('onSharedText', { text });
});
holy.on('sync:state', (state: object) => emit('onSync', { state: JSON.stringify(state) }));
holy.on('sync:tell', (peer: string, text: string) => emit('onSyncTell', { peer, text }));
holy.on('update:part', (part: number) => emit('onUpdate', { part }));

/** The same as the Kotlin module on a phone, with the same names. */
const HolyPlayer = {
  addListener,

  setQueue: async (list: string, index: number, positionMs: number, play: boolean) =>
    engine.setQueue(tracks(list), index, positionMs, play),
  reorder: async (list: string, index: number) => engine.reorder(tracks(list), index),
  insert: async (list: string, index: number) => engine.insert(tracks(list), index),
  remove: async (index: number) => engine.remove(index),
  move: async (from: number, to: number) => engine.move(from, to),
  play: async () => engine.play(),
  pause: async () => engine.pause(),
  next: async () => engine.next(),
  previous: async () => engine.previous(),
  skipTo: async (index: number) => engine.skipTo(index),
  seekTo: async (positionMs: number) => engine.seekTo(positionMs),
  setRepeat: async (mode: 'off' | 'one' | 'all') => engine.setRepeat(mode),
  setSleepTimer: async (delayMs: number, atEnd: boolean) => engine.setSleepTimer(delayMs, atEnd),
  describe: async (list: string) => engine.describe(tracks(list)),
  setLiked: async (trackId: string, isLiked: boolean) => {
    if (engine.state().trackId === trackId) holy.tell('player:shown', { isLiked });
  },
  setCover: async (trackId: string, url: string) => {
    engine.setCover(trackId, url);
    downloads.addCover(trackId, url);
  },
  setLyrics: async () => undefined,
  configure: async ({ levelling, cacheBytes }: { levelling?: boolean; cacheBytes?: number }) => {
    if (levelling !== undefined) engine.setLevelling(levelling);
    if (cacheBytes !== undefined) holy.tell('audio:limit', cacheBytes);
  },
  getState: async () => (engine.hasQueue() ? engine.state() : null),
  getVolume: async () => engine.getVolume(),
  setVolume: async (value: number) => engine.setVolume(value),
  openEqualizer: async () => {
    emit('openEqualizer');
    return true;
  },

  resolve: async (id: number, stream: NativeStream) => resolveStream(id, stream),
  reject: async (id: number, code: string, message: string) => rejectStream(id, code, message),

  download: async (list: string) => downloads.download(tracks(list)),
  cancelDownloads: downloads.forget,
  deleteDownloads: downloads.forget,
  getDownloads: async () => downloads.list(),
  getStorage: () => holy.ask<{ cache: number; downloads: number }>('audio:sizes'),
  clearCache: () => holy.ask<void>('audio:clear'),

  analyseArtwork: analyse,
  hearLines,
  getDeviceMusic: async () => JSON.stringify(await holy.ask('music:list')),
  deleteDeviceMusic: (ids: string[]) => holy.ask<string[]>('music:delete', ids),

  mayInstallUpdates: () => true,
  downloadUpdate: (url: string, sha256: string | null) => holy.ask<string>('update:download', url, sha256),
  cancelUpdate: () => holy.tell('update:cancel'),
  installUpdate: (path: string) => holy.ask<boolean>('update:install', path),

  updatesQuietly: () => true,
  setQuietUpdate: () => undefined,
  isMetered: () => false,

  syncStart: async () => JSON.stringify(await holy.ask('sync:start')),
  syncOpen: async (isOpen: boolean) => holy.tell('sync:open', isOpen),
  syncBusy: async () => undefined,
  // A new device is added on the phone.
  syncLink: async () => false,
  syncConfirm: async () => false,
  syncForget: async () => undefined,
  syncUnlink: (peer: string) => holy.ask<void>('sync:unlink', peer),
  syncAsk: (peer: string, text: string) => holy.ask<string>('sync:ask', peer, text),
  syncAnswer: async () => undefined,
  syncOffer: async () => undefined,
  syncTell: async (peer: string, text: string) => holy.tell('sync:say', peer, text),
  syncFetch: async (peer: string, trackId: string) => {
    const news = await holy.ask<string>('sync:fetch', peer, trackId);
    downloads.adopt(trackId, news);
    return news;
  },

  readPicture: (uri: string) => holy.ask<string | null>('files:readPicture', uri),
  keepPicture: async (picture: string) =>
    holy.ask<string>(
      'files:savePicture',
      await (await fetch(`data:;base64,${picture}`)).arrayBuffer(),
      false,
    ),

  pickPicture,
  cropPicture,
  forgetPicture: (uri: string) => holy.ask<void>('files:forgetPicture', uri),
  pickTexts: (names: string) => holy.ask('files:texts', names),
  pinWidget: () => false,

  httpRequest: (id: number, url: string, init: NativeHttpInit) =>
    holy.ask<{ status: number; url: string; body: string }>('http:request', id, url, init),
  httpCancel: (id: number) => holy.tell('http:cancel', id),
  wait: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  isOnline: () => navigator.onLine,
  hasInternet: () => navigator.onLine,
  getDevice: () => device,
  leaveIntro: () => {
    leaveIntro();
    if (!isShown) {
      isShown = true;
      // It is made of parts of the app itself, so it may come only after it.
      void import('../shell').then(({ openShell }) => openShell());
    }
    return false;
  },
  setIntro,
  sink,
  rise,
  watchSmoothness: () => undefined,
  takeSharedText: () => {
    const text = shared;
    shared = null;
    return text;
  },
};

export default HolyPlayer;
