const { protocol } = require('electron');
const { createHash } = require('crypto');
const { readFileSync, renameSync, writeFileSync } = require('fs');
const { mkdir, readFile, rm, writeFile } = require('fs/promises');
const path = require('path');

const { answer, hear, tell } = require('./bridge');
const { load } = require('./network');
const { folder } = require('./paths');

/**
 * The sound of songs. It lies on the disk in blocks: those of a song that is being listened to come
 * one after another, and a downloaded song is simply one whose blocks are all there and are kept.
 * YouTube serves short requests at full speed, but slows down or cuts off a single long one.
 */
const BLOCK = 512 * 1024;
const WAIT_MS = 20_000;
/** Songs may be listened to again; the oldest of them make room for new ones. */
const DEFAULT_LIMIT = 512 * 1024 * 1024;

let home;
let limit = DEFAULT_LIMIT;
/** By `cacheKey`, which begins with the id of the track. */
const songs = new Map();
const byId = new Map();
const coming = new Map();
/** What is being filled now, by `cacheKey`. */
const filling = new Map();

const idOf = (key) => createHash('sha1').update(key).digest('hex');
const placeOf = (song, block) => path.join(home, song.id, String(block));

// region The list of songs

let saving = null;
function save() {
  saving ??= setTimeout(saveNow, 1500);
}

function saveNow() {
  clearTimeout(saving);
  saving = null;
  if (!home) return;
  const list = [...songs.values()]
    .filter(({ have }) => have.size > 0)
    .map(({ headers, url, pieces, have, ...song }) => ({
      ...song,
      have: [...have],
      // The addresses are of no use later, but without the lengths a list cannot be read again.
      pieces: pieces?.map(({ start, end }) => ({ start, end })),
    }));
  const file = path.join(home, 'songs.json');
  writeFileSync(`${file}.new`, JSON.stringify(list));
  renameSync(`${file}.new`, file);
}

function read() {
  try {
    for (const song of JSON.parse(readFileSync(path.join(home, 'songs.json'), 'utf8'))) {
      add({ ...song, have: new Set(song.have) });
    }
  } catch {
    // The first start, or the list was lost: the songs will come again.
  }
}

function add(song) {
  songs.set(song.key, song);
  byId.set(song.id, song);
  return song;
}

function isWhole(song) {
  return song.count > 0 && song.have.size >= song.count;
}

async function forget(song) {
  songs.delete(song.key);
  byId.delete(song.id);
  filling.get(song.key)?.abort();
  await rm(path.join(home, song.id), { recursive: true, force: true });
  save();
}

/** The oldest songs go, but never those that are kept or have just been played. */
async function makeRoom() {
  const loose = [...songs.values()].filter(({ keep }) => !keep).sort((a, b) => a.usedAt - b.usedAt);
  let used = loose.reduce((sum, { bytes }) => sum + bytes, 0);
  for (const song of loose) {
    if (used <= limit || Date.now() - song.usedAt < 60_000) break;
    used -= song.bytes;
    await forget(song);
  }
}

// endregion

// region Loading

class Refusal extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

async function ask(url, headers, range) {
  const response = await load(url, {
    headers: { ...headers, ...(range && { Range: `bytes=${range}` }) },
    signal: AbortSignal.timeout(WAIT_MS),
  });
  if (!response.ok) throw new Refusal(response.status);
  return response;
}

async function keepBlock(song, block, bytes) {
  await mkdir(path.join(home, song.id), { recursive: true });
  await writeFile(placeOf(song, block), bytes);
  if (songs.get(song.key) !== song) return;
  if (!song.have.has(block)) song.bytes += bytes.length;
  song.have.add(block);
  save();
}

async function loadBlock(song, block) {
  if (song.kind === 'hls') {
    const piece = song.pieces[block];
    if (!piece?.url) throw new Refusal(410);
    const range = piece.end !== undefined ? `${piece.start}-${piece.end}` : undefined;
    const bytes = Buffer.from(await (await ask(piece.url, song.headers, range)).arrayBuffer());
    await keepBlock(song, block, bytes);
    return bytes;
  }
  if (!song.url) throw new Refusal(410);
  const start = block * BLOCK;
  const end = song.size ? Math.min(start + BLOCK, song.size) - 1 : start + BLOCK - 1;
  const response = await ask(song.url, song.headers, `${start}-${end}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (response.status === 206) {
    const all = Number(/\/(\d+)$/.exec(response.headers.get('content-range') ?? '')?.[1]);
    if (all && all !== song.size) {
      song.size = all;
      song.count = Math.ceil(all / BLOCK);
    }
    await keepBlock(song, block, bytes);
    return bytes;
  }
  // The server knows nothing of parts and has sent all of it.
  song.size = bytes.length;
  song.count = Math.ceil(bytes.length / BLOCK);
  for (let i = 0; i < song.count; i++) await keepBlock(song, i, bytes.subarray(i * BLOCK, (i + 1) * BLOCK));
  return bytes.subarray(start, start + BLOCK);
}

/** A block from the disk, or from the network if it is not there yet. Nobody loads the same one twice. */
async function blockOf(song, block) {
  if (song.have.has(block)) {
    try {
      return await readFile(placeOf(song, block));
    } catch {
      song.have.delete(block);
    }
  }
  const name = `${song.id}/${block}`;
  let work = coming.get(name);
  if (!work) {
    work = loadBlock(song, block).finally(() => coming.delete(name));
    coming.set(name, work);
  }
  return work;
}

/** Brings all the blocks that are still missing. */
async function fill(key, { isQuiet = false } = {}) {
  const song = songs.get(key);
  if (!song) throw new Refusal(410);
  if (filling.has(key)) return filling.get(key).work;
  const controller = new AbortController();
  const work = (async () => {
    let told = 0;
    for (let block = 0; block === 0 || block < song.count; block++) {
      if (controller.signal.aborted) throw new Error('Cancelled');
      if (!song.have.has(block)) await blockOf(song, block);
      if (!isQuiet && Date.now() - told > 400) {
        told = Date.now();
        tell('audio:filled', key, song.have.size / Math.max(1, song.count), song.bytes);
      }
    }
    return song.bytes;
  })().finally(() => filling.delete(key));
  filling.set(key, { work, abort: () => controller.abort() });
  return work;
}

// endregion

// region Lists of pieces

/** `#EXT-X-KEY:METHOD=AES-128,URI="…"` */
const quoted = (line, name) => new RegExp(`${name}="([^"]*)"`).exec(line)?.[1];

async function readList(url, headers, depth = 0) {
  const response = await ask(url, headers);
  const text = await response.text();
  const base = response.url || url;
  const lines = text.split(/\r?\n/);
  if (!lines.some((line) => line.startsWith('#EXT-X-STREAM-INF'))) return { lines, base };
  if (depth > 1) throw new Error('A list of lists of lists');
  let best = null;
  lines.forEach((line, index) => {
    if (!line.startsWith('#EXT-X-STREAM-INF')) return;
    const rate = Number(/[:,]BANDWIDTH=(\d+)/.exec(line)?.[1] ?? 0);
    const address = lines.slice(index + 1).find((next) => next && !next.startsWith('#'));
    if (address && (!best || rate > best.rate)) best = { rate, address };
  });
  if (!best) throw new Error('An empty list');
  return readList(new URL(best.address, base).href, headers, depth + 1);
}

/** The same list, but every address in it is the number of a piece. */
function numbered({ lines, base }) {
  const pieces = [];
  let range;
  let last = 0;
  const put = (address, bytes) => {
    const [length, from] = (bytes ?? '').split('@').map(Number);
    const start = Number.isFinite(from) ? from : last;
    if (length) last = start + length;
    pieces.push({ url: new URL(address, base).href, ...(length && { start, end: start + length - 1 }) });
    return String(pieces.length - 1);
  };
  const list = lines.flatMap((line) => {
    if (line.startsWith('#EXT-X-BYTERANGE:')) {
      range = line.slice(17);
      return [];
    }
    if (line.startsWith('#EXT-X-MAP:') || (line.startsWith('#EXT-X-KEY:') && quoted(line, 'URI'))) {
      const address = quoted(line, 'URI');
      const number = put(address, quoted(line, 'BYTERANGE'));
      return [line.replace(/,?BYTERANGE="[^"]*"/, '').replace(`"${address}"`, `"${number}"`)];
    }
    if (!line || line.startsWith('#')) return [line];
    const number = put(line, range);
    range = undefined;
    return [number];
  });
  return { list: list.join('\n'), pieces };
}

// endregion

/** The app has found where the sound of a track is. Answers with the address the player opens. */
async function open(stream) {
  const { cacheKey: key, kind, url, headers = {}, mimeType, contentLength, gain = 1, isMain = true } = stream;
  let song = songs.get(key);
  if (!song || song.kind !== kind) {
    if (song) await forget(song);
    song = add({
      key,
      id: idOf(key),
      kind,
      size: 0,
      count: 0,
      have: new Set(),
      bytes: 0,
      keep: false,
      usedAt: 0,
    });
  }
  if (kind === 'hls') {
    const { list, pieces } = numbered(await readList(url, headers));
    if (song.list && song.pieces.length !== pieces.length) {
      song.have.clear();
      song.bytes = 0;
    }
    Object.assign(song, { list, pieces, count: pieces.length });
  } else if (contentLength) {
    if (song.size && song.size !== contentLength) {
      song.have.clear();
      song.bytes = 0;
    }
    song.size = contentLength;
    song.count = Math.ceil(contentLength / BLOCK);
  }
  Object.assign(song, { url, headers, mimeType, gain, usedAt: Date.now() });
  save();
  if (isMain) void makeRoom();
  return describe(song);
}

function describe(song) {
  const address =
    song.kind === 'hls' ? `holy-audio://list/${song.id}/list.m3u8` : `holy-audio://song/${song.id}`;
  return {
    key: song.key,
    kind: song.kind,
    address,
    gain: song.gain,
    isWhole: isWhole(song),
    bytes: song.bytes,
  };
}

const ofTrack = (trackId) =>
  [...songs.values()]
    .filter(({ key }) => key.startsWith(`${trackId}/`))
    .sort(
      (a, b) =>
        Number(b.keep) - Number(a.keep) || Number(isWhole(b)) - Number(isWhole(a)) || b.usedAt - a.usedAt,
    );

/** A song that plays without asking anybody. */
function find(trackId) {
  const song = ofTrack(trackId).find(isWhole);
  if (!song) return null;
  song.usedAt = Date.now();
  save();
  return describe(song);
}

/** What there is of a song from its beginning up to the first gap, as one file. */
async function join(trackId) {
  const song = ofTrack(trackId)[0];
  if (!song || song.count === 0) return null;
  const parts = [];
  for (let block = 0; block < song.count && song.have.has(block); block++) {
    // Keys of pieces are not sound, and a locked song cannot be heard anyway.
    parts.push(await readFile(placeOf(song, block)));
  }
  if (parts.length === 0 || song.list?.includes('#EXT-X-KEY')) return null;
  return {
    name: `${song.key} ${parts.length}`,
    bytes: Buffer.concat(parts),
    isWhole: parts.length === song.count,
  };
}

const OPEN_TO_ALL = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': '*' };

function rangeOf(request, size) {
  const [, from, to] = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') ?? '') ?? [];
  if (from === undefined) return { start: 0, end: size - 1, isPart: false };
  if (from === '') return { start: Math.max(0, size - Number(to)), end: size - 1, isPart: true };
  return { start: Number(from), end: to ? Math.min(Number(to), size - 1) : size - 1, isPart: true };
}

/** The song as a file that can be read from any place, although not all of it is there yet. */
async function answerSong(request, song) {
  song.usedAt = Date.now();
  if (!song.size) await blockOf(song, 0);
  const { start, end, isPart } = rangeOf(request, song.size);
  if (start >= song.size) {
    return new Response(null, {
      status: 416,
      headers: { ...OPEN_TO_ALL, 'Content-Range': `bytes */${song.size}` },
    });
  }
  let at = start;
  let isOver = false;
  const body = new ReadableStream({
    async pull(controller) {
      if (at > end) return controller.close();
      const block = Math.floor(at / BLOCK);
      try {
        const bytes = await blockOf(song, block);
        if (isOver) return;
        const from = at - block * BLOCK;
        const part = bytes.subarray(from, Math.min(bytes.length, end - block * BLOCK + 1));
        if (part.length === 0) throw new Error('The file has ended too early');
        at += part.length;
        controller.enqueue(new Uint8Array(part));
      } catch (error) {
        if (isOver) return;
        tell('audio:failed', song.key, error.status ?? 0, String(error.message));
        controller.error(error);
      }
    },
    cancel() {
      isOver = true;
    },
  });
  return new Response(body, {
    status: isPart ? 206 : 200,
    headers: {
      ...OPEN_TO_ALL,
      'Accept-Ranges': 'bytes',
      'Content-Type': (song.mimeType ?? 'audio/mpeg').split(';')[0],
      'Content-Length': String(end - start + 1),
      ...(isPart && { 'Content-Range': `bytes ${start}-${end}/${song.size}` }),
    },
  });
}

async function answerAudio(request) {
  const { hostname, pathname } = new URL(request.url);
  const [id, piece] = pathname.slice(1).split('/');
  const song = byId.get(id);
  if (!song) return new Response(null, { status: 404, headers: OPEN_TO_ALL });
  try {
    if (hostname === 'song') return await answerSong(request, song);
    if (piece === 'list.m3u8') {
      return new Response(song.list, {
        headers: { ...OPEN_TO_ALL, 'Content-Type': 'application/vnd.apple.mpegurl' },
      });
    }
    return new Response(new Uint8Array(await blockOf(song, Number(piece))), { headers: OPEN_TO_ALL });
  } catch (error) {
    tell('audio:failed', song.key, error.status ?? 0, String(error.message));
    return new Response(null, { status: error.status ?? 502, headers: OPEN_TO_ALL });
  }
}

const sizes = () => {
  let cache = 0;
  let downloads = 0;
  for (const { keep, bytes } of songs.values()) {
    if (keep) downloads += bytes;
    else cache += bytes;
  }
  return { cache, downloads };
};

function install() {
  home = folder('audio');
  read();

  protocol.handle('holy-audio', answerAudio);

  answer('audio:open', open);
  answer('audio:find', find);
  answer('audio:join', join);
  answer('audio:fill', (key, options) => fill(key, options));
  hear('audio:rest', (key) => filling.get(key)?.abort());
  answer('audio:keep', (key) => {
    const song = songs.get(key);
    return Boolean(song) && keepWhole(song);
  });
  answer('audio:drop', async (trackIds) => {
    for (const id of trackIds) for (const song of ofTrack(id)) await forget(song);
  });
  answer('audio:kept', () =>
    [...songs.values()]
      .filter((song) => song.keep && isWhole(song))
      .map(({ key, bytes }) => ({ key, bytes })),
  );
  answer('audio:sizes', sizes);
  answer('audio:clear', async () => {
    for (const song of [...songs.values()]) if (!song.keep) await forget(song);
  });
  hear('audio:limit', (bytes) => {
    limit = bytes;
    void makeRoom();
  });
  require('electron').app.on('before-quit', saveNow);
}

/** A song that comes from the phone. The same one may be playing here right now: then its blocks are filled up. */
async function replace(about) {
  const known = songs.get(about.key);
  if (known && known.kind === about.kind && known.count === about.count && known.size === about.size) {
    return known;
  }
  if (known) await forget(known);
  return add({ ...about, id: idOf(about.key), have: new Set(), bytes: 0, keep: false, usedAt: Date.now() });
}

function keepWhole(song) {
  if (!isWhole(song)) return false;
  song.keep = true;
  saveNow();
  return true;
}

module.exports = { BLOCK, forget, install, keepBlock, keepWhole, numbered, replace };
