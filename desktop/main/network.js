const { net, session } = require('electron');

const { answer, hear } = require('./bridge');

/** Requests to the services go apart from the pages: no cookies, nothing remembered between them. */
let apart;
const running = new Map();

/** Files of the computer are not for requests. */
const isWeb = (url) => /^https?:\/\//i.test(url);
const quiet = () => (apart ??= session.fromPartition('services', { cache: false }));

function load(url, init) {
  if (!isWeb(url)) throw new Error('Not an address of the internet');
  return quiet().fetch(url, {
    credentials: 'omit',
    cache: 'no-store',
    bypassCustomProtocolHandlers: true,
    ...init,
  });
}

async function request(id, url, { method, headers, body, timeoutMs }) {
  const controller = new AbortController();
  running.set(id, controller);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await load(url, { method, headers, body, signal: controller.signal });
    return { status: response.status, url: response.url || url, body: await response.text() };
  } finally {
    clearTimeout(timer);
    running.delete(id);
  }
}

/** A picture, wherever it is: the page itself may show it, but not look at its points. */
async function bytes(url) {
  if (!isWeb(url)) throw new Error('Not an address of the internet');
  const response = await session.defaultSession.fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.arrayBuffer();
}

function install() {
  answer('http:bytes', bytes);
  answer('http:request', request);
  hear('http:cancel', (id) => running.get(id)?.abort());
  answer('http:online', () => net.isOnline());
}

module.exports = { install, load };
