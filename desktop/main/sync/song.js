const { createHash } = require('crypto');
const { rm, statfs, writeFile } = require('fs/promises');
const path = require('path');

const audio = require('../audio');
const { coverFile } = require('../files');
const { folder } = require('../paths');

/** Windows itself needs some room. */
const ROOM = 500 * 1024 * 1024;

/** The name the phone has given to a piece of a song: `UUID.nameUUIDFromBytes` of its path. */
function pieceKey(cacheKey, address) {
  const { pathname } = new URL(address);
  const hash = createHash('md5').update(decodeURIComponent(pathname)).digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex');
  return `${cacheKey}/${hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')}`;
}

/** The list the phone has played this song by, and the address it lay at. */
function listOf(stream, files) {
  let address = stream.url;
  for (let depth = 0; depth < 3; depth++) {
    const text = files.get(pieceKey(stream.cacheKey, address))?.toString('utf8');
    if (!text) break;
    const lines = text.split(/\r?\n/);
    if (!lines.some((line) => line.startsWith('#EXT-X-STREAM-INF'))) return { lines, base: address };
    // Only one of the qualities has been downloaded.
    const known = lines.find(
      (line) =>
        line && !line.startsWith('#') && files.has(pieceKey(stream.cacheKey, new URL(line, address).href)),
    );
    if (!known) break;
    address = new URL(known, address).href;
  }
  throw new Error('No list');
}

/**
 * Puts a song that comes from a phone on the disk, as if it had been downloaded here. First come its
 * `parts` one after another, then the cover.
 */
async function songOf({ track, about: words, stream, parts, cover, size }) {
  const { bavail, bsize } = await statfs(folder('audio'));
  if (bavail * bsize < size + ROOM) throw new Error('no-room');
  for (const { at, length } of parts) {
    if (at.length !== 1 || at[0][0] !== 0 || at[0][1] !== length) throw new Error('A song with gaps');
  }
  if (!stream.isHls && parts.length !== 1) throw new Error('Not one file');

  const files = new Map();
  let part = 0;
  let held = [];
  let have = 0;
  let song = null;
  let block = 0;
  let picture = null;
  const about = { key: stream.cacheKey, mimeType: stream.mimeType ?? undefined, gain: stream.gain ?? 1 };

  const start = async (more) => {
    song = await audio.replace({ ...about, ...more });
    return song;
  };
  const isCover = () => part >= parts.length;
  const wanted = () => {
    if (isCover()) return cover;
    if (stream.isHls) return parts[part].length;
    return Math.min(audio.BLOCK, parts[0].length - block * audio.BLOCK);
  };
  const flush = async () => {
    const bytes = Buffer.concat(held);
    held = [];
    have = 0;
    if (isCover()) {
      picture = bytes;
    } else if (stream.isHls) {
      files.set(parts[part].key, bytes);
      part++;
    } else {
      song ??= await start({
        kind: 'progressive',
        size: parts[0].length,
        count: Math.ceil(parts[0].length / audio.BLOCK),
      });
      await audio.keepBlock(song, block++, bytes);
      if (block >= song.count) part++;
    }
  };

  return {
    async write(bytes) {
      let rest = bytes;
      while (rest.length > 0) {
        const taken = rest.subarray(0, wanted() - have);
        if (taken.length === 0) throw new Error('Too much');
        held.push(taken);
        have += taken.length;
        rest = rest.subarray(taken.length);
        if (have === wanted()) await flush();
      }
    },
    async end() {
      if (stream.isHls) {
        const { list, pieces } = audio.numbered(listOf(stream, files));
        await start({ kind: 'hls', size: 0, count: pieces.length, list, pieces });
        for (const [index, piece] of pieces.entries()) {
          const file = files.get(pieceKey(stream.cacheKey, piece.url));
          if (!file) throw new Error('A piece is missing');
          const bytes = piece.end === undefined ? file : file.subarray(piece.start, piece.end + 1);
          await audio.keepBlock(song, index, bytes);
        }
      }
      if (!song || !audio.keepWhole(song)) throw new Error('It is not whole');
      let address = null;
      if (picture) {
        const { file, url } = coverFile(track);
        await writeFile(file, picture);
        address = url;
      }
      return JSON.stringify({ bytes: song.bytes, cover: address, about: words });
    },
    async drop() {
      if (song && !song.keep) await audio.forget(song);
      if (picture) await rm(path.normalize(coverFile(track).file), { force: true });
    },
  };
}

module.exports = { pieceKey, songOf };
