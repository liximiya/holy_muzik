const { app, dialog, protocol, shell } = require('electron');
const { createHash } = require('crypto');
const { createReadStream, existsSync, watch } = require('fs');
const { readdir, readFile, stat, writeFile } = require('fs/promises');
const path = require('path');
const { Readable } = require('stream');

const { answer, tell } = require('./bridge');
const { note } = require('./database');
const { SOUND } = require('./open');
const { folder } = require('./paths');

const SHORTEST_S = 30;
const DEEPEST = 8;
const COVERS = ['cover', 'folder', 'front', 'album', 'albumart'];
const TYPES = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
  '.mka': 'audio/webm',
};

/** What is known of a file, by its path. It is read again only when the file has changed. */
let known = new Map();
const byId = new Map();
let library;
let watchers = [];

const idOf = (file) => createHash('sha1').update(file.toLowerCase()).digest('hex').slice(0, 16);

/** The folder with music of Windows itself, until the user has chosen others. */
function folders() {
  return note('folders') ?? [app.getPath('music')].filter(existsSync);
}

async function filesIn(place, depth = 0) {
  let inside;
  try {
    inside = await readdir(place, { withFileTypes: true });
  } catch {
    return [];
  }
  const lists = await Promise.all(
    inside.map((entry) => {
      const file = path.join(place, entry.name);
      if (entry.isDirectory()) {
        return depth < DEEPEST && !entry.name.startsWith('.') && !entry.name.startsWith('$')
          ? filesIn(file, depth + 1)
          : [];
      }
      return SOUND.test(entry.name) ? [file] : [];
    }),
  );
  return lists.flat();
}

async function describe(file) {
  const { size, mtimeMs, birthtimeMs } = await stat(file);
  const before = known.get(file);
  if (before && before.size === size && before.mtimeMs === mtimeMs) return before;
  let tags = { common: {}, format: {} };
  try {
    const { parseFile } = await (library ??= import('music-metadata'));
    tags = await parseFile(file, { duration: true, skipCovers: true });
  } catch {
    // Without tags the name of the file says enough.
  }
  const { title, artist, album } = tags.common;
  const song = {
    file,
    size,
    mtimeMs,
    id: idOf(file),
    title: title || path.basename(file, path.extname(file)),
    artist: artist || undefined,
    album: album || undefined,
    seconds: tags.format.duration ?? 0,
    addedAt: birthtimeMs || mtimeMs,
  };
  known.set(file, song);
  return song;
}

/** As the app knows songs of a phone. */
const toSong = ({ id, title, artist, album, seconds, addedAt, file }) => ({
  id,
  title,
  artist,
  album,
  addedAt,
  cover: `holy-file://tag/${id}`,
  durationMs: Math.round(seconds * 1000),
  file: path.basename(file),
});

async function describeAll(files) {
  const songs = [];
  for (let i = 0; i < files.length; i += 8) {
    const part = await Promise.all(files.slice(i, i + 8).map((file) => describe(file).catch(() => null)));
    songs.push(...part.filter(Boolean));
  }
  songs.forEach((song) => byId.set(song.id, song.file));
  return songs;
}

async function list() {
  await restore;
  const files = [...new Set((await Promise.all(folders().map((place) => filesIn(place)))).flat())];
  const songs = await describeAll(files);
  void writeFile(path.join(folder('data'), 'files.json'), JSON.stringify([...known.values()])).catch(
    () => undefined,
  );
  return songs
    .filter(({ seconds }) => seconds === 0 || seconds >= SHORTEST_S)
    .sort((a, b) => b.addedAt - a.addedAt)
    .map(toSong);
}

let restore;
async function readKnown() {
  try {
    const songs = JSON.parse(await readFile(path.join(folder('data'), 'files.json'), 'utf8'));
    known = new Map(songs.map((song) => [song.file, song]));
    songs.forEach(({ id, file }) => byId.set(id, file));
  } catch {
    // Nothing has been read yet.
  }
}

function follow() {
  watchers.forEach((one) => one.close());
  let timer;
  watchers = folders().flatMap((place) => {
    try {
      const one = watch(place, { recursive: true }, (_, name) => {
        if (name && !SOUND.test(name)) return;
        clearTimeout(timer);
        timer = setTimeout(() => tell('music:changed'), 2000);
      });
      one.on('error', () => one.close());
      return [one];
    } catch {
      return [];
    }
  });
}

function setFolders(places) {
  note('folders', places);
  follow();
  tell('music:changed');
  return places;
}

async function addFolder() {
  const { filePaths, canceled } = await dialog.showOpenDialog({ properties: ['openDirectory'] });
  if (canceled || !filePaths[0]) return folders();
  return setFolders([...new Set([...folders(), filePaths[0]])]);
}

async function coverOf(id) {
  const file = byId.get(id);
  if (!file) return null;
  const { parseFile } = await (library ??= import('music-metadata'));
  const picture = await parseFile(file, { duration: false })
    .then(({ common }) => common.picture?.[0])
    .catch(() => undefined);
  if (picture) return { type: picture.format, bytes: picture.data };
  const near = await readdir(path.dirname(file)).catch(() => []);
  const found = near.find(
    (name) => COVERS.includes(path.parse(name).name.toLowerCase()) && /\.(jpe?g|png|webp)$/i.test(name),
  );
  if (!found) return null;
  return {
    type: /\.png$/i.test(found) ? 'image/png' : /\.webp$/i.test(found) ? 'image/webp' : 'image/jpeg',
    bytes: await readFile(path.join(path.dirname(file), found)),
  };
}

const OPEN_TO_ALL = { 'Access-Control-Allow-Origin': '*' };

async function answerSound(request, id) {
  const file = byId.get(id);
  if (!file || !existsSync(file)) return new Response(null, { status: 404, headers: OPEN_TO_ALL });
  const { size } = await stat(file);
  const [, from, to] = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') ?? '') ?? [];
  const start = from ? Number(from) : 0;
  const end = to ? Math.min(Number(to), size - 1) : size - 1;
  if (start > end)
    return new Response(null, {
      status: 416,
      headers: { ...OPEN_TO_ALL, 'Content-Range': `bytes */${size}` },
    });
  return new Response(Readable.toWeb(createReadStream(file, { start, end })), {
    status: from === undefined ? 200 : 206,
    headers: {
      ...OPEN_TO_ALL,
      'Accept-Ranges': 'bytes',
      'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': String(end - start + 1),
      ...(from !== undefined && { 'Content-Range': `bytes ${start}-${end}/${size}` }),
    },
  });
}

/** `holy-file://music/<id>`, `holy-file://tag/<id>` and pictures the app itself has saved. */
async function answerFile(request) {
  const { hostname, pathname } = new URL(request.url);
  const name = path.basename(decodeURIComponent(pathname));
  await restore;
  if (hostname === 'music') return answerSound(request, name);
  if (hostname === 'tag') {
    const cover = await coverOf(name).catch(() => null);
    if (!cover) return new Response(null, { status: 404, headers: OPEN_TO_ALL });
    return new Response(new Uint8Array(cover.bytes), {
      headers: { ...OPEN_TO_ALL, 'Content-Type': cover.type, 'Cache-Control': 'max-age=3600' },
    });
  }
  if (hostname !== 'covers' && hostname !== 'pictures') return new Response(null, { status: 404 });
  try {
    const bytes = await readFile(path.join(folder(hostname), name));
    return new Response(new Uint8Array(bytes), { headers: { ...OPEN_TO_ALL, 'Content-Type': 'image/jpeg' } });
  } catch {
    return new Response(null, { status: 404, headers: OPEN_TO_ALL });
  }
}

function install() {
  restore = readKnown();
  protocol.handle('holy-file', answerFile);
  answer('music:list', list);
  answer('music:describe', async (files) => {
    await restore;
    // A folder dropped on the window is all the songs in it.
    const all = await Promise.all(
      files.map(async (file) =>
        (await stat(file).catch(() => null))?.isDirectory() ? filesIn(file) : SOUND.test(file) ? [file] : [],
      ),
    );
    const names = new Intl.Collator(undefined, { numeric: true });
    return (await describeAll(all.flat().sort(names.compare))).map(toSong);
  });
  answer('music:has', async (id) => {
    await restore;
    return existsSync(byId.get(id) ?? '');
  });
  answer('music:bytes', async (id) => readFile(byId.get(id)));
  answer('music:folders', folders);
  answer('music:addFolder', addFolder);
  answer('music:removeFolder', (place) => setFolders(folders().filter((one) => one !== place)));
  answer('music:show', (id) => byId.has(id) && shell.showItemInFolder(byId.get(id)));
  // Into the bin, where they can be taken back from.
  answer('music:delete', async (ids) => {
    const gone = [];
    for (const id of ids) {
      const file = byId.get(id);
      const isGone =
        !file ||
        !existsSync(file) ||
        (await shell.trashItem(file).then(
          () => true,
          () => false,
        ));
      if (!isGone) continue;
      gone.push(id);
      known.delete(file);
    }
    return gone;
  });
  follow();
}

module.exports = { install };
