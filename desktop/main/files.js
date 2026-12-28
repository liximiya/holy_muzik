const { dialog, session } = require('electron');
const { createHash, randomUUID } = require('crypto');
const { existsSync } = require('fs');
const { readFile, rm, stat, writeFile } = require('fs/promises');
const path = require('path');
const { inflateRawSync } = require('zlib');

const { answer } = require('./bridge');
const { folder } = require('./paths');

/** Longer texts are not lists of songs. */
const LONGEST = 48 * 1024 * 1024;

/** The files of an archive: services pack so whatever they give to whoever asks for their own data. */
function unpack(zip) {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not an archive');
  let at = zip.readUInt32LE(end + 16);
  return Array.from({ length: zip.readUInt16LE(end + 10) }, () => {
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const skip = zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    const place = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + skip;
    const read = () => {
      const start = place + 30 + zip.readUInt16LE(place + 26) + zip.readUInt16LE(place + 28);
      const bytes = zip.subarray(start, start + packed);
      return method === 0 ? bytes : inflateRawSync(bytes, { maxOutputLength: LONGEST });
    };
    return { name, read };
  });
}

/** Where the cover of a downloaded song is kept, and its address for the page. */
function coverFile(trackId) {
  const name = `${createHash('sha1').update(trackId).digest('hex')}.jpg`;
  return { file: path.join(folder('covers'), name), url: `holy-file://covers/${name}` };
}

async function readTexts(file, names) {
  if ((await stat(file)).size > LONGEST * 4) throw new Error('The file is too large');
  const bytes = await readFile(file);
  if (bytes.toString('latin1', 0, 2) !== 'PK')
    return [{ name: path.basename(file), text: bytes.toString('utf8') }];
  const wanted = new RegExp(names, 'i');
  return unpack(bytes)
    .map((entry) => ({ ...entry, name: entry.name.split('/').pop() }))
    .filter(({ name }) => name && wanted.test(name))
    .map(({ name, read }) => ({ name, text: read().toString('utf8') }));
}

async function pick(filters, isMany) {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    filters,
    properties: isMany ? ['openFile', 'multiSelections'] : ['openFile'],
  });
  return canceled ? [] : filePaths;
}

function install() {
  answer('files:picture', async () => {
    const [file] = await pick(
      [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'] }],
      false,
    );
    return file ? readFile(file) : null;
  });
  answer('files:savePicture', async (bytes, isPicked) => {
    const name = isPicked ? 'picked.jpg' : `${randomUUID()}.jpg`;
    await writeFile(path.join(folder('pictures'), name), Buffer.from(bytes));
    return `holy-file://pictures/${name}${isPicked ? `?${Date.now()}` : ''}`;
  });
  answer('files:forgetPicture', async (address) => {
    if (!address.startsWith('holy-file://pictures/')) return;
    await rm(path.join(folder('pictures'), path.basename(new URL(address).pathname)), { force: true });
  });
  /** Pictures of playlists go from one device to another as text. */
  answer('files:readPicture', async (address) => {
    if (!address.startsWith('holy-file://pictures/')) return null;
    const file = path.join(folder('pictures'), path.basename(new URL(address).pathname));
    return (await readFile(file)).toString('base64');
  });
  answer('files:texts', async (names) => {
    const files = await pick(
      [
        { name: 'Lists', extensions: ['zip', 'json', 'csv', 'txt', 'm3u', 'm3u8'] },
        { name: '*', extensions: ['*'] },
      ],
      true,
    );
    return files.length === 0
      ? null
      : (await Promise.all(files.map((file) => readTexts(file, names)))).flat();
  });

  /** The cover of a downloaded song is there without the internet too. */
  answer('files:saveCover', async (trackId, url) => {
    if (!/^https?:/.test(url)) return url;
    const { file, url: address } = coverFile(trackId);
    if (!existsSync(file)) {
      const response = await session.defaultSession.fetch(url);
      if (!response.ok) return null;
      await writeFile(file, Buffer.from(await response.arrayBuffer()));
    }
    return address;
  });
  answer('files:forgetCovers', async (trackIds) => {
    for (const id of trackIds) {
      await rm(coverFile(id).file, { force: true });
    }
  });
}

module.exports = { coverFile, install };
