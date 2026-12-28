import { NativeModule, requireNativeModule, requireNativeView } from 'expo';
import type { Ref } from 'react';
import type { ProcessedColorValue, ViewProps } from 'react-native';

/** A track in the queue. The whole object comes back in `onResolve`. */
export interface PlayerTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  durationMs: number;
  /** Shown in the notification and on the lock screen. */
  cover?: string;
}

export interface PlayerState {
  trackId: string | null;
  index: number;
  isPlaying: boolean;
  /** True also while the sound is still loading. */
  wantsToPlay: boolean;
  status: 'idle' | 'buffering' | 'ready' | 'ended' | 'offline';
  positionMs: number;
  /** 0 until the track is loaded. */
  durationMs: number;
  /** When `positionMs` was true, in `Date.now()` time. The position is not sent every second. */
  timestamp: number;
  /** 0 = the sleep timer is off. */
  sleepAt: number;
  sleepsAtEnd: boolean;
}

export interface ResolveRequest {
  requestId: number;
  /** JSON of the `PlayerTrack`, exactly as it was queued. */
  track: string;
  purpose: 'play' | 'download';
  /** The previous stream did not play; a different one is needed. */
  retry: boolean;
  isMetered: boolean;
}

export interface NativeStream {
  url: string;
  kind: 'progressive' | 'hls';
  mimeType?: string;
  headers?: Record<string, string>;
  contentLength?: number;
  cacheKey: string;
  gain?: number;
}

export interface HeardLines {
  /**
   * How probable it is that somebody begins to sing a line, fifty times a second: logarithms of the
   * odds in steps of 1/16.
   */
  lines: Uint8Array;
  /** The song was heard to its end, and not only as far as it has been loaded. */
  isWhole: boolean;
}

export interface DownloadInfo {
  id: string;
  status: 'queued' | 'active' | 'done' | 'failed' | 'removing' | 'removed';
  percent?: number;
  bytes?: number;
  /** `file://` address of the saved cover. */
  cover?: string | null;
}

export interface ArtworkLook {
  /** The melted cover for `AuraView`: a square of `RRGGBB`, row after row. */
  mesh: string;
  /** Light, for signs and texts. */
  accent: string;
  /** Saturated and dark, for large soft spots. */
  glow: string;
  /** Bright, for the ring of light. */
  halo: string;
  /** Nearly black, for tinted glass. */
  surface: string;
}

export interface DeviceInfo {
  /** The same after the app has been installed anew. */
  id: string;
  /** Of the app itself. Only a computer tells it: the one written into its pages may be an old one. */
  version?: string;
  sdk: number;
  ramMb: number;
  isLowRam: boolean;
  cores: number;
  isPowerSaving: boolean;
  allowsBlur: boolean;
  isTv: boolean;
  /** The best one first: `arm64-v8a`, `armeabi-v7a`… */
  processors: string[];
}

/** A song that is already on the phone. */
export interface DeviceSong {
  id: string;
  title: string;
  artist?: string;
  album?: string;
  cover: string;
  durationMs: number;
  addedAt: number;
  /** The name of the file. */
  file?: string;
}

export interface PickedPicture {
  uri: string;
  width: number;
  height: number;
}

/** A text file chosen by the user. */
export interface PickedText {
  name: string;
  text: string;
}

export interface NativeHttpInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
}

type HolyPlayerEvents = {
  onState: (state: PlayerState) => void;
  /** The player needs audio: answer with `resolve` or `reject`. */
  onResolve: (request: ResolveRequest) => void;
  /** No service has this track; the player has moved on. */
  onTrackFailed: (event: { trackId: string; code: string; message: string }) => void;
  /** The heart in the notification or in a widget was pressed. */
  onLike: (event: { trackId: string; isLiked: boolean }) => void;
  /** The repeat button in the notification or in a widget was pressed. */
  onRepeat: (event: { mode: 'off' | 'one' | 'all' }) => void;
  onVolume: (event: { volume: number }) => void;
  onDownloads: (event: { items: DownloadInfo[] }) => void;
  /** Something was sent here with the "Share" button of another app. */
  onSharedText: (event: { text: string }) => void;
  /** 0…1, how much of a new version has been downloaded. */
  onUpdate: (event: { part: number }) => void;
  /** The phone does not keep up with what is drawn; see `watchSmoothness`. */
  onHeavy: () => void;
  /** The phone has reached the internet again after a time without it. */
  onInternet: () => void;
  /** Something has changed about the user's other devices: JSON, the same as from `syncStart`. */
  onSync: (event: { state: string }) => void;
  /** Another device asks: answer with `syncAnswer`. */
  onSyncAsk: (event: { peer: string; id: number; text: string }) => void;
  onSyncTell: (event: { peer: string; text: string }) => void;
};

/** Lists of tracks are passed as JSON strings: for long queues it is much faster than objects. */
declare class HolyPlayerModule extends NativeModule<HolyPlayerEvents> {
  setQueue(tracks: string, index: number, positionMs: number, play: boolean): Promise<void>;
  /** A new order around the current track, which keeps playing. */
  reorder(tracks: string, index: number): Promise<void>;
  insert(tracks: string, index: number): Promise<void>;
  remove(index: number): Promise<void>;
  move(from: number, to: number): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  skipTo(index: number): Promise<void>;
  seekTo(positionMs: number): Promise<void>;
  setRepeat(mode: 'off' | 'one' | 'all'): Promise<void>;
  setSleepTimer(delayMs: number, atEndOfTrack: boolean): Promise<void>;
  /** Another name or cover for a song in the queue; JSON of an array of tracks. */
  describe(tracks: string): Promise<void>;
  setLiked(trackId: string, liked: boolean): Promise<void>;
  /** For a track queued or downloaded without a cover. Does not interrupt the sound. */
  setCover(trackId: string, url: string): Promise<void>;
  /** Words for the widgets: JSON of `[[ms, "line"], …]`. Ignored if the song has already changed. */
  setLyrics(trackId: string, lines: string): Promise<void>;
  configure(options: {
    levelling?: boolean;
    cacheBytes?: number;
    wifiOnlyDownloads?: boolean;
  }): Promise<void>;
  /** Null if nothing has been queued since the app started. */
  getState(): Promise<PlayerState | null>;
  getVolume(): Promise<number>;
  setVolume(value: number): Promise<void>;
  /** False if the phone has no system equalizer. */
  openEqualizer(): Promise<boolean>;

  resolve(requestId: number, stream: NativeStream): Promise<void>;
  reject(requestId: number, code: string, message: string): Promise<void>;

  download(tracks: string): Promise<void>;
  /** For songs that are still coming. */
  cancelDownloads(ids: string[]): Promise<void>;
  /** For songs that are there, or have failed. Resolves when their files are gone. */
  deleteDownloads(ids: string[]): Promise<void>;
  getDownloads(): Promise<DownloadInfo[]>;
  getStorage(): Promise<{ cache: number; downloads: number }>;
  clearCache(): Promise<void>;

  analyseArtwork(url: string): Promise<ArtworkLook>;
  /**
   * Listens to a song as far as it is on the phone. Null if there is too little of it yet, or if it
   * cannot be heard at all. Takes seconds.
   */
  hearLines(trackId: string): Promise<HeardLines | null>;
  /** JSON of `DeviceSong[]`, newest first. Needs the permission to read audio files. */
  getDeviceMusic(): Promise<string>;
  /** Deletes the files themselves and answers with the ids of those that are gone. Android asks the user first. */
  deleteDeviceMusic(ids: string[]): Promise<string[]>;
  /** False until the user has allowed this app to install others, which is needed to update it. */
  mayInstallUpdates(): boolean;
  /** Returns the path of the file, checked against `sha256` and the signature of this very app. */
  downloadUpdate(url: string, sha256: string | null): Promise<string>;
  cancelUpdate(): void;
  /** Android asks the user once more and closes the app to replace it. False if the user has said no. */
  installUpdate(path: string): Promise<boolean>;
  /** A new version can be installed while the app is not on the screen, without a single question. */
  updatesQuietly(): boolean;
  /** The next update need not be told about. */
  setQuietUpdate(isQuiet: boolean): void;
  /** The internet here is paid for by how much is loaded. */
  isMetered(): boolean;

  /** Begins to look for the user's other devices. Resolves with JSON of `Links` in `services/sync`. */
  syncStart(): Promise<string>;
  /** The page of the sync is open: only then can a device be added. */
  syncOpen(isOpen: boolean): Promise<void>;
  /** Songs are on their way, and leaving the app must not stop them. */
  syncBusy(isBusy: boolean): Promise<void>;
  /** On a phone: calls a device that was found. True when it shows its code. */
  syncLink(peer: string): Promise<boolean>;
  /** The code from the screen of that device. False if it is another one. */
  syncConfirm(code: string): Promise<boolean>;
  syncForget(): Promise<void>;
  syncUnlink(peer: string): Promise<void>;
  syncAsk(peer: string, text: string): Promise<string>;
  syncAnswer(peer: string, id: number, text: string | null, error: string | null): Promise<void>;
  syncTell(peer: string, text: string): Promise<void>;
  /**
   * Brings a downloaded song over from the phone and keeps it as if it had been downloaded here.
   * Resolves with JSON of `{ bytes, cover }`.
   */
  syncFetch(peer: string, trackId: string): Promise<string>;
  /**
   * On a phone: its own files that linked devices may ask for. JSON of an array of songs as they are
   * called there, each with `own`, its id here.
   */
  syncOffer(songs: string): Promise<void>;

  /** A picture made by `cropPicture` or the cover of a file of the phone, in base64, and back. */
  readPicture(uri: string): Promise<string | null>;
  keepPicture(picture: string): Promise<string>;

  /** Lets the user choose a picture. Null if they have changed their mind. */
  pickPicture(): Promise<PickedPicture | null>;
  /** Cuts a square out of a picked picture, in its own points, and keeps it. Returns its address. */
  cropPicture(uri: string, left: number, top: number, side: number): Promise<string>;
  /** Deletes a picture made by `cropPicture`, and nothing else. */
  forgetPicture(uri: string): Promise<void>;
  /**
   * Lets the user choose text files. Archives are opened, and of what is inside only the files are
   * taken whose name fits the regular expression `names`. Null if they have changed their mind.
   */
  pickTexts(names: string): Promise<PickedText[] | null>;
  /** Asks the launcher to add a widget. False if it cannot. */
  pinWidget(kind: 'cover' | 'player'): boolean;
  httpRequest(
    id: number,
    url: string,
    init: NativeHttpInit,
  ): Promise<{ status: number; url: string; body: string }>;
  httpCancel(id: number): void;
  /** A pause that is over in time with the screen off too, unlike `setTimeout`. */
  wait(ms: number): Promise<void>;
  /** False if the phone is connected to nothing at all. */
  isOnline(): boolean;
  /** False also if the network it is connected to leads nowhere. */
  hasInternet(): boolean;
  getDevice(): DeviceInfo;
  /** The app is drawn and may be shown. Returns false if there is no intro that will do it. */
  leaveIntro(): boolean;
  /** Whether the intro plays the next time the app is opened. */
  setIntro(isWanted: boolean): void;
  /** The view with this number gives in under a finger, down to `scale`, and comes back with `rise`. */
  sink(tag: number, scale: number): void;
  rise(tag: number): void;
  /** Counts pictures that are late, and says `onHeavy` when there are too many for long. */
  watchSmoothness(isWanted: boolean): void;
  /** The text the app was opened with by "Share", once. */
  takeSharedText(): string | null;
}

/** The ring of light. Lengths are in points; `tint` is what `processColor` returns. */
export interface HaloViewProps extends ViewProps {
  ringWidth: number;
  ringHeight: number;
  /** From the top of the view to the centre of the ring. */
  ringTop: number;
  thickness: number;
  /** How far the light spreads. */
  reach: number;
  /** How far down it falls on what is under the ring. */
  fall: number;
  tint: ProcessedColorValue | null | undefined;
  isLit: boolean;
  isActive: boolean;
  listens: boolean;
  isStill: boolean;
  isSimple: boolean;
}

export const HaloView = requireNativeView<HaloViewProps>('HolyPlayer', 'HolyHalo');

/** The ring of light with covers circling along it. */
export const OrbitView = requireNativeView<HaloViewProps & { covers: string[]; discRadius: number }>(
  'HolyPlayer',
  'HolyOrbit',
);

/** The living colour of a page. */
export interface AuraViewProps extends ViewProps {
  /** `ArtworkLook.mesh`. A new one spreads from `originX`, `originY` (parts of the view). */
  mesh: string;
  /** 0…1, how much darker the lower part is. */
  veil: number;
  /** 0…1, the brightness of all of it. */
  light: number;
  /** False while something covers it. */
  isActive: boolean;
  /** Flows faster and breathes with the bass. */
  listens: boolean;
  /** Music plays: without it the colour comes to rest after a while. */
  isAwake: boolean;
  /** Changes colours, but does not flow by itself. */
  isStill: boolean;
  originX: number;
  originY: number;
}

export const AuraView = requireNativeView<AuraViewProps>('HolyPlayer', 'HolyAura');

/** `nativeID` of the button on which the arrows of a remote stand when a part of the screen opens. */
export const FIRST = 'first';

export interface ZoneViewProps extends ViewProps {
  /** Something covers it: the arrows of a remote cannot get in, and later they stand where they were. */
  isShut?: boolean;
  /** It stands beside a page: one comes to it by going left, and it never calls anybody. */
  isAside?: boolean;
}

/** A part of the screen. `GlassTargetView` and `RevealView` are such parts too. */
export const ZoneView = requireNativeView<ZoneViewProps>('HolyPlayer', 'HolyZone');

interface ArrowsViewProps extends ViewProps {
  /** Goes up and down, and only after it has been taken with the middle button of the remote. */
  isCarried?: boolean;
  onStep: (event: { nativeEvent: { by: number } }) => void;
  onTake?: (event: { nativeEvent: { isTaken: boolean } }) => void;
}

/** Takes the arrows to the left and to the right, more than one step at a time if they are held. */
export const ArrowsView = requireNativeView<ArrowsViewProps>('HolyPlayer', 'HolyArrows');

/** What can be seen through a `GlassView` that stands beside it (or beside a parent of the glass). */
export const GlassTargetView = requireNativeView<ZoneViewProps>('HolyPlayer', 'HolyGlassTarget');

/** A piece of glass. Lengths are in points; `tint` is what `processColor` returns. */
export interface GlassViewProps extends ViewProps {
  radius: number;
  /** Stands on the lower edge of the screen: its lower corners are square. */
  isStanding: boolean;
  /** Bends and melts what is behind it. Needs Android 12, and Android 13 to bend. */
  isReal: boolean;
  blur: number;
  tint: ProcessedColorValue | null | undefined;
  /** 0…1, how milky it is. */
  milk: number;
  /** 0…1, how bright its edge is. */
  rim: number;
}

export const GlassView = requireNativeView<GlassViewProps>('HolyPlayer', 'HolyGlass');

/** Four bars that jump to the bass of the song that is playing. */
export const BarsView = requireNativeView<ViewProps & { isMoving: boolean; barHeight: number }>(
  'HolyPlayer',
  'HolyBars',
);

/** Fades in once, when it comes to the screen. */
export interface AppearViewProps extends ViewProps {
  /** How far from its place it starts, in points. */
  fromX: number;
  fromY: number;
  /** In milliseconds. With no duration it is simply there. */
  duration: number;
  delay: number;
}

export const AppearView = requireNativeView<AppearViewProps>('HolyPlayer', 'HolyAppear');

/** An icon as wide as it is high, drawn on a square of 24 points. */
export interface SignViewProps extends ViewProps {
  /**
   * Its parts, one on each line: a word and a path of SVG. A `line` is drawn, a `soft` one only half as
   * strongly, a `solid` is filled, a `shape` is both if the icon `isFilled`, and then a `hole` is cut out of it.
   */
  parts: string;
  tint: ProcessedColorValue | null | undefined;
  thickness: number;
  isFilled: boolean;
}

export const SignView = requireNativeView<SignViewProps>('HolyPlayer', 'HolySign');

/** A cover, as large as it is told by its style. Of the addresses the first is shown that opens. */
export interface CoverViewProps extends ViewProps {
  source: string | null | undefined;
  spare: string | null | undefined;
  /** A smaller copy, most likely already loaded, for as long as the sharp one is on its way. */
  preview: string | undefined;
  /** `parts` of an icon that stands there if there is no picture. */
  sign: string | undefined;
  /** In points. */
  corner: number;
}

export const CoverView = requireNativeView<CoverViewProps>('HolyPlayer', 'HolyCover');

/** The picture of a card, which melts towards the words at the bottom. */
export interface PictureViewProps extends ViewProps {
  source: string | undefined;
  /** The colour of the glass the words are written on. */
  surface: ProcessedColorValue | null | undefined;
}

export const PictureView = requireNativeView<PictureViewProps>('HolyPlayer', 'HolyPicture');

interface MeltViewProps extends ViewProps {
  fromTop: number;
  fromBottom: number;
  fromLeft?: number;
}

/** Its contents melt away within so many points from the edges. */
export const MeltView = requireNativeView<MeltViewProps>('HolyPlayer', 'HolyMelt');

/**
 * The colour of the page once more, over the upper edge of what scrolls: that melts away under it
 * instead of being cut. Down to `whole` points nothing can be seen through it. Must lie inside a
 * `GlassTargetView` whose first child is an `AuraView`.
 */
export const CurtainView = requireNativeView<ViewProps & { whole: number }>('HolyPlayer', 'HolyCurtain');

/**
 * A part of a long page. Far from the screen it is not drawn at all. With `isPicture` it is drawn
 * once and then moved as a picture: for what turns or fades as a whole and does not change by itself.
 */
export const PartView = requireNativeView<ViewProps & { isPicture?: boolean }>('HolyPlayer', 'HolyPart');

/** A page of the internet. It may go only to `hosts` and what is below them, over https. */
export interface WebPageRef {
  /** Runs a script in the page. Returns its result as JSON, or null if there is no page. */
  run(script: string): Promise<string | null>;
}

export interface WebPageViewProps extends ViewProps {
  url: string;
  /** Read together with a new `url`. If empty, the page is told the truth. */
  userAgent?: string;
  hosts: string[];
  onFailure?: (event: { nativeEvent: { message: string } }) => void;
  /** The page has asked for a site that is not among `hosts`. */
  onBlocked?: (event: { nativeEvent: { host: string } }) => void;
  ref?: Ref<WebPageRef>;
}

export const WebPageView = requireNativeView<WebPageViewProps>('HolyPlayer', 'HolyWebPage');

/**
 * A window that grows from a capsule to the whole screen. It is as open as its first child is moved
 * to the right: by 1000 points when it is fully open.
 */
export interface RevealViewProps extends ZoneViewProps {
  fromX: number;
  fromY: number;
  fromWidth: number;
  fromHeight: number;
  fromRadius: number;
  toRadius: number;
  /** The screen does not go out by itself. */
  isAwake?: boolean;
}

export const RevealView = requireNativeView<RevealViewProps>('HolyPlayer', 'HolyReveal');

/** Covers a place where a finger coming from the edge of the screen must not mean "back". */
export const EdgeView = requireNativeView<ViewProps>('HolyPlayer', 'HolyEdge');

export default requireNativeModule<HolyPlayerModule>('HolyPlayer');
