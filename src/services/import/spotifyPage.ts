import { at, list, num, str } from '@/lib/json';
import { trackId, type Track } from '@/providers/types';

/**
 * What only the listener can see in Spotify is read from its own page: they sign in there, the page
 * shows them their songs, and the app writes down the rows. Nothing else on the page is read.
 */

const PLAYER = 'https://open.spotify.com';
export const LIKED_PAGE = `${PLAYER}/collection/tracks`;
/** After signing in the user is sent to their songs. */
export const SIGN_IN_PAGE = `https://accounts.spotify.com/login?continue=${encodeURIComponent(LIKED_PAGE)}`;
/** Where one can sign in. Google is missing: it lets nobody in from inside another app. */
export const SIGN_IN_HOSTS = ['spotify.com', 'apple.com', 'facebook.com'];

export function playlistPage(sourceId: string): string {
  return `${PLAYER}/playlist/${sourceId}`;
}

/**
 * Runs in the page: describes the rows that exist at the moment and scrolls to the last song, for
 * the page to add the next ones. The page is made as wide as on a computer, or it would hide a part
 * of each row. Under the list there may be another one, with advice, hence the first list is kept.
 */
export const READ_ROWS = `(() => {
  const here = { host: location.hostname, path: location.pathname, total: 0, end: 0, rows: [] };
  if (here.host !== 'open.spotify.com') return here;
  const meta = document.querySelector('meta[name=viewport]');
  if (meta && meta.content !== 'width=1100') meta.content = 'width=1100';
  const isSong = 'a[href*="/track/"]';
  const mine = window.holy && window.holy.list.isConnected ? window.holy : (window.holy = null);
  const found = mine
    ? mine.list
    : [...document.querySelectorAll('[role="grid"]')].find((grid) => grid.querySelector(isSong));
  if (!found) return here;
  window.holy = mine || { list: found, place: 0, stops: 0 };
  here.total = Math.max(0, Number(found.getAttribute('aria-rowcount')) - 1);
  let place = 0;
  let song = null;
  let last = null;
  for (const row of found.querySelectorAll('[role="row"]')) {
    const index = Number(row.getAttribute('aria-rowindex'));
    if (index > here.end) [here.end, last] = [index, row];
    const link = row.querySelector(isSong);
    if (!link) continue;
    if (index > place) [place, song] = [index, row];
    const names = (path) => [...row.querySelectorAll('a[href*="/' + path + '/"]')].map((a) => a.textContent);
    const image = row.querySelector('img');
    const cells = row.querySelectorAll('[role="gridcell"]');
    here.rows.push({
      place: index,
      id: link.getAttribute('href').split('/track/')[1],
      title: link.textContent,
      artists: names('artist'),
      album: names('album')[0],
      time: cells.length ? cells[cells.length - 1].textContent : '',
      cover: image ? image.src : undefined,
    });
  }
  window.holy.stops = place > window.holy.place ? 0 : window.holy.stops + 1;
  window.holy.place = Math.max(place, window.holy.place);
  // Rows without a link are still loading, but if that lasts, they are files of the user: go past them.
  const target = window.holy.stops > 8 ? last : song;
  if (target) target.scrollIntoView();
  return here;
})()`;

/** Runs in the page: says no more than where it is. */
const WHERE = '({ host: location.hostname, path: location.pathname })';

export interface PageState {
  /**
   * Nothing is loaded yet; the user has to sign in; they have signed in, but were sent to the
   * settings of their account; the songs are here or will be in a moment.
   */
  at: 'nowhere' | 'signIn' | 'account' | 'player';
  path: string;
  /** How many songs the page promises. */
  total: number;
  /** The last row has been reached. */
  isEnd: boolean;
  /** By their place in the list. */
  rows: Map<number, Track>;
}

/** "3:47", "1:02:10" */
function toMs(time: string | undefined): number {
  const [, hours = 0, minutes, seconds] = time?.match(/(?:(\d+):)?(\d{1,2}):(\d{2})/) ?? [];
  return minutes ? ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 : 0;
}

/** Rows have tiny covers; a large copy of each lies beside it. */
function largeCover(url: string | undefined): string | undefined {
  return url?.replace(/(\/image\/ab67616d0000)(?:4851|1e02)/, '$1b273');
}

/** Understands the answer of `READ_ROWS`. */
export function readPage(answer: string | null): PageState {
  let json: unknown = null;
  try {
    json = JSON.parse(answer ?? 'null');
  } catch {
    // One page is just being replaced with another.
  }
  const host = str(at(json, 'host')) ?? '';
  const rows = new Map<number, Track>();
  for (const row of list(at(json, 'rows'))) {
    const place = num(at(row, 'place'));
    const id = str(at(row, 'id'))?.match(/^\w+/)?.[0];
    const title = str(at(row, 'title'))?.trim();
    const artist = list(at(row, 'artists'))
      .map((name) => str(name)?.trim())
      .filter(Boolean)
      .join(', ');
    if (!place || !id || !title || !artist) continue;
    rows.set(place, {
      id: trackId('spotify', id),
      source: 'spotify',
      sourceId: id,
      title,
      artist,
      album: str(at(row, 'album')),
      durationMs: toMs(str(at(row, 'time'))),
      artworkUrl: largeCover(str(at(row, 'cover'))),
    });
  }
  const path = str(at(json, 'path')) ?? '';
  const total = num(at(json, 'total')) ?? 0;
  const isAccount = host === 'www.spotify.com' || /\/status\/?$/.test(path);
  return {
    at: !host ? 'nowhere' : host === 'open.spotify.com' ? 'player' : isAccount ? 'account' : 'signIn',
    path,
    total,
    // The heading is a row too.
    isEnd: total > 0 && (num(at(json, 'end')) ?? 0) > total,
    rows,
  };
}

export interface Reading {
  at: PageState['at'];
  songs: readonly Track[];
  total: number;
  /** The songs should have been here long ago: the page may be asking the user about something. */
  isStuck: boolean;
}

export interface Songs {
  tracks: readonly Track[];
  total: number;
  /** False if the page has stopped before the end of the list. */
  isWhole: boolean;
}

interface ReadingOptions {
  onChange: (reading: Reading) => void;
  signal: AbortSignal;
  wait?: (ms: number) => Promise<unknown>;
}

const PAUSE = 250;
/** So many looks in a row without anything new, about fifteen seconds, and nothing more will come. */
const PATIENCE = 45;
/** After that the user is left alone with the page: it has its own reasons to go elsewhere. */
const LEADS = 3;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until the user has signed in: the page then leaves for the songs or for their account. */
export async function waitForSignIn(
  run: (script: string) => Promise<string | null>,
  { onChange, signal, wait = sleep }: ReadingOptions,
): Promise<void> {
  while (!signal.aborted) {
    const { at } = readPage(await run(WHERE));
    if (signal.aborted) return;
    onChange({ at, songs: [], total: 0, isStuck: false });
    if (at === 'player' || at === 'account') return;
    await wait(PAUSE * 2);
  }
}

/** Waits until the page has come to `list` and reads it to the end, screen after screen. */
export async function readSongs(
  run: (script: string) => Promise<string | null>,
  list: string,
  { onChange, signal, wait = sleep }: ReadingOptions,
): Promise<Songs> {
  const wanted = list.slice(PLAYER.length);
  const found = new Map<number, Track>();
  let songs: readonly Track[] = [];
  let total = 0;
  let looks = 0;
  let leads = 0;
  let isWhole = false;
  while (!signal.aborted) {
    const page = readPage(await run(READ_ROWS));
    if (signal.aborted) break;
    const isHere = page.at === 'player' && page.path.includes(wanted);
    const isElsewhere = page.at === 'account' || (page.at === 'player' && !isHere);
    const before = found.size;
    // The user may wander off to songs that are not theirs.
    if (isHere) for (const [place, track] of page.rows) found.set(place, track);
    const hasNew = found.size > before;
    looks = hasNew || page.at !== 'player' ? 0 : looks + 1;
    if (isHere) total = Math.max(total, page.total);
    if (hasNew) songs = [...found].sort(([a], [b]) => a - b).map(([, track]) => track);
    onChange({ at: page.at, songs, total, isStuck: found.size === 0 && looks > PATIENCE });
    // The page may learn how long the list is only when it has loaded more of it.
    isWhole = total > 0 && (found.size >= total || page.isEnd) && looks > 8;
    if (found.size > 0 && (isWhole || looks > PATIENCE)) break;
    if (isElsewhere && leads < LEADS) {
      leads += 1;
      await run(`location.href = ${JSON.stringify(list)}`);
      await wait(PAUSE * 12);
    }
    await wait(PAUSE);
  }
  return { tracks: songs, total, isWhole };
}
