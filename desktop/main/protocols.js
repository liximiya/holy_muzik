const { protocol } = require('electron');
const { readFile } = require('fs/promises');
const path = require('path');

const { page } = require('./paths');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.bin': 'application/octet-stream',
};

/** Scripts come only from the app itself, whatever is written in the name of a song. */
const RULES = [
  "default-src 'self' holy:",
  "script-src 'self' holy:",
  "worker-src 'self' holy: blob:",
  "style-src 'self' holy: 'unsafe-inline'",
  "font-src 'self' holy: data:",
  'img-src * data: blob: holy: holy-file:',
  'media-src holy: holy-audio: holy-file: blob:',
  'connect-src holy: holy-audio: holy-file: https: blob: data:',
  'frame-src https:',
  "object-src 'none'",
].join('; ');

/** While the app is being written its pages come from `expo start`, and everything else from the disk. */
const DEV = process.env.HOLY_DEV;

async function answerPage(request) {
  if (DEV) return answerDev(request);
  const wanted = decodeURIComponent(new URL(request.url).pathname);
  const file = path.normalize(path.join(page, wanted));
  const isInside = file.startsWith(page + path.sep);
  // Every other address is a screen, and the router of the app knows which one.
  const name = isInside && path.extname(file) ? file : path.join(page, 'index.html');
  try {
    const type = TYPES[path.extname(name).toLowerCase()] ?? 'application/octet-stream';
    return new Response(await readFile(name), {
      headers: { 'Content-Type': type, 'Content-Security-Policy': RULES, 'Cache-Control': 'no-cache' },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

async function answerDev(request) {
  const { pathname, search } = new URL(request.url);
  for (const folder of [path.join(page, '..', 'static'), page]) {
    if (!/^\/(fonts|ear|holy\.css)/.test(pathname)) break;
    const bytes = await readFile(path.join(folder, pathname)).catch(() => null);
    if (bytes)
      return new Response(bytes, { headers: { 'Content-Type': TYPES[path.extname(pathname)] ?? '' } });
  }
  const response = await fetch(DEV + pathname + search);
  return new Response(await response.arrayBuffer(), {
    headers: { 'Content-Type': response.headers.get('content-type') ?? '' },
  });
}

function install() {
  protocol.handle('holy', answerPage);
}

module.exports = { install };
