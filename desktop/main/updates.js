const { app, session } = require('electron');
const { spawn } = require('child_process');
const { createHash } = require('crypto');
const { createWriteStream } = require('fs');
const { rename, rm } = require('fs/promises');
const path = require('path');

const { answer, hear, tell } = require('./bridge');
const { note } = require('./database');
const { folder } = require('./paths');

/** A new version comes from the repository of the app and from nowhere else. */
const HOME = 'https://github.com/liximiya/holy_muzik/releases/download/';

let loading = null;
let ready = null;

async function download(url, sha256) {
  if (!url.startsWith(HOME) || !sha256) throw new Error('Not a version of this app');
  if (ready?.sha256 === sha256) return ready.file;
  loading?.abort();
  const controller = (loading = new AbortController());
  const response = await session.defaultSession.fetch(url, { signal: controller.signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const size = Number(response.headers.get('content-length')) || 0;
  const file = path.join(folder('updates'), 'Holy-Setup.exe');
  const part = `${file}.part`;
  const hash = createHash('sha256');
  const out = createWriteStream(part);
  try {
    let done = 0;
    let told = 0;
    for await (const bytes of response.body) {
      hash.update(bytes);
      if (!out.write(bytes)) await new Promise((resolve) => out.once('drain', resolve));
      done += bytes.length;
      if (size && Date.now() - told > 200) {
        told = Date.now();
        tell('update:part', done / size);
      }
    }
    await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
    if (hash.digest('hex') !== sha256.toLowerCase()) throw new Error('The file is damaged');
    await rename(part, file);
    ready = { file, sha256 };
    return file;
  } catch (error) {
    out.destroy();
    await rm(part, { force: true });
    throw error;
  }
}

function install() {
  answer('update:download', download);
  hear('update:cancel', () => loading?.abort());
  answer('update:install', (file) => {
    if (!app.isPackaged || file !== ready?.file) return false;
    const window = require('./window');
    if (window.isSeen()) begin(['--updated']);
    else {
      // Nobody has to see how it is replaced, or that it has come back.
      note('hiddenSince', Date.now());
      begin(['/S', '--updated', '--force-run']);
    }
    window.leave();
    return true;
  });
  // Whoever has turned this off is asked by the page of the app.
  hear('update:auto', (next) => (isAuto = next));
  // The computer is not being switched off: then Electron does not say this.
  app.on('will-quit', () => {
    if (app.isPackaged && isAuto && ready && !isBegun) begin(['/S', '--updated']);
  });
}

let isAuto = false;
let isBegun = false;

function begin(options) {
  isBegun = true;
  spawn(ready.file, options, { detached: true, stdio: 'ignore' }).unref();
}

/** The app has just been replaced while its window was hidden, and comes back the same way. */
function comesBackHidden() {
  const since = note('hiddenSince');
  if (!since) return false;
  note('hiddenSince', 0);
  return process.argv.includes('--updated') && Date.now() - since < 10 * 60_000;
}

module.exports = { comesBackHidden, install };
