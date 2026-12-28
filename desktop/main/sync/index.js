const { createSocket } = require('dgram');
const { randomUUID } = require('crypto');
const { Socket } = require('net');
const { hostname, networkInterfaces } = require('os');

const { answer, hear, tell } = require('../bridge');
const { note } = require('../database');
const { greet, meet } = require('./channel');
const { songOf } = require('./song');

/** The same number in `Sync.kt`. */
const PORT = 47815;
/** How often a phone is looked for: with the page of the sync open, beside other windows, and hidden. */
const OFTEN = 1500;
const SOMETIMES = 15_000;
const SELDOM = 60_000;
/** A connection that has said nothing for so long is gone. */
const SILENCE = 70_000;

let about;
/** `{ id, name, key, address }` of the phones that are known. */
let links = [];
const sessions = new Map();
const connecting = new Set();
let isOpen = false;
let isSeen = true;
let code = null;
let meeting = null;
let air = null;
let timer;

const told = () => ({
  linked: links.map(({ id, name }) => ({ id, name, kind: 'phone', isNear: sessions.has(id) })),
  found: [],
  code,
});
const news = () => tell('sync:state', told());

function keep(next) {
  links = next;
  note('sync.links', links);
  news();
  look();
}

// region Looking for the phone

function addresses() {
  const all = ['255.255.255.255', ...links.map(({ address }) => address)];
  for (const { address, netmask, family, internal } of Object.values(networkInterfaces()).flat()) {
    if (family !== 'IPv4' || internal) continue;
    const mask = netmask.split('.').map(Number);
    all.push(
      address
        .split('.')
        .map((part, i) => Number(part) | (~mask[i] & 255))
        .join('.'),
    );
  }
  // Only for checks beside the real app.
  if (process.env.HOLY_PROFILE) all.push(process.env.HOLY_PHONE);
  return new Set(all.filter(Boolean));
}

function look() {
  clearTimeout(timer);
  const isNeeded = isOpen || links.some(({ id }) => !sessions.has(id));
  if (!isNeeded) {
    air?.close();
    air = null;
    return;
  }
  if (!air) {
    const socket = createSocket('udp4');
    air = socket;
    socket.on('message', heard);
    socket.on('error', () => {
      socket.close();
      if (air === socket) air = null;
    });
    socket.bind(0, () => {
      socket.setBroadcast(true);
      call();
    });
  } else {
    call();
  }
  timer = setTimeout(look, isOpen ? OFTEN : isSeen ? SOMETIMES : SELDOM);
}

function call() {
  const words = Buffer.from(
    JSON.stringify({ holy: 1, ...about, open: isOpen, known: links.map(({ id }) => id) }),
  );
  for (const address of addresses()) air?.send(words, PORT, address, () => undefined);
}

function heard(message, { address }) {
  let phone;
  try {
    phone = JSON.parse(message.toString('utf8'));
  } catch {
    return;
  }
  if (phone.holy !== 1 || typeof phone.id !== 'string' || !Number.isInteger(phone.port)) return;
  const link = links.find(({ id }) => id === phone.id);
  if (phone.link && isOpen) void getAcquainted(address, phone.port);
  else if (link && !sessions.has(link.id)) void connect(link, address, phone.port);
}

function reach(address, port) {
  const socket = new Socket();
  socket.setNoDelay(true);
  socket.setTimeout(10_000, () => socket.destroy(new Error('Silence')));
  socket.on('error', () => undefined);
  return new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.connect(port, address, () => resolve(socket));
  });
}

async function getAcquainted(address, port) {
  if (meeting) return;
  meeting = { socket: null };
  const mine = meeting;
  try {
    mine.socket = await reach(address, port);
    // The user is typing the code.
    mine.socket.setTimeout(120_000);
    const phone = await meet(mine.socket, about, (next) => {
      code = next;
      news();
    });
    const link = { id: phone.id, name: phone.name, key: phone.key.toString('base64'), address };
    sessions.get(link.id)?.close();
    keep([...links.filter(({ id }) => id !== link.id), link]);
  } catch {
    // The code was wrong, or the phone has gone. It will call again if it is still wanted.
  } finally {
    mine.socket?.destroy();
    meeting = null;
    code = null;
    news();
    if (isOpen) look();
  }
}

// endregion

// region Talking to it

/** One connection with a known phone. It lasts as long as both apps are open. */
class Session {
  constructor(link, socket, channel) {
    Object.assign(this, { link, socket, channel, waiting: new Map(), last: 0, song: null });
    this.pulse = setInterval(() => channel.send({ k: 'ping' }), 25_000);
    socket.setTimeout(SILENCE);
  }

  ask(message) {
    const id = ++this.last;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.channel.send({ ...message, id });
    });
  }

  end(id, error, value) {
    const waiting = this.waiting.get(id);
    this.waiting.delete(id);
    if (error) waiting?.reject(new Error(error));
    else waiting?.resolve(value);
  }

  async listen() {
    for (;;) {
      const { value, bytes } = await this.channel.next();
      if (bytes) await this.take(bytes);
      else if (value.k === 'answer') this.end(value.id, value.error, value.text);
      else if (value.k === 'tell') tell('sync:tell', this.link.id, value.text);
      else if (value.k === 'file') await this.begin(value);
      else if (value.k === 'none') this.end(value.id, 'none');
      else if (value.k === 'bye') {
        keep(links.filter(({ id }) => id !== this.link.id));
        return;
      }
    }
  }

  /** A song that cannot be kept is still read to its end: the connection goes on after it. */
  async begin({ id, info }) {
    const song = { id, left: info.size, writer: null, error: null };
    this.song = song;
    try {
      song.writer = await songOf(info);
    } catch (error) {
      song.error = error;
    }
    if (song.left === 0) await this.finish();
  }

  async take(bytes) {
    const { song } = this;
    if (!song) throw new Error('Nobody has asked for this');
    song.left -= bytes.length;
    try {
      if (!song.error) await song.writer.write(bytes);
    } catch (error) {
      song.error = error;
    }
    if (song.left <= 0) await this.finish();
  }

  async finish() {
    const { id, writer, error } = this.song;
    this.song = null;
    try {
      if (error) throw error;
      this.end(id, null, await writer.end());
    } catch (failure) {
      await writer?.drop();
      this.end(id, failure.message);
    }
  }

  close() {
    this.socket.destroy();
  }
}

async function connect(link, address, port) {
  // Two answers may come at once, from two networks.
  if (connecting.has(link.id)) return;
  connecting.add(link.id);
  let socket;
  let session;
  try {
    socket = await reach(address, port);
    const channel = await greet(socket, {
      id: about.id,
      phone: link.id,
      key: Buffer.from(link.key, 'base64'),
    });
    session = new Session(link, socket, channel);
    sessions.set(link.id, session);
    connecting.delete(link.id);
    if (link.address !== address) {
      link.address = address;
      note('sync.links', links);
    }
    news();
    look();
    await session.listen();
  } catch {
    // It has gone. When it is back it will be found again.
  } finally {
    clearInterval(session?.pulse);
    socket?.destroy();
    await session?.song?.writer?.drop();
    for (const { reject } of session?.waiting.values() ?? []) reject(new Error('gone'));
    connecting.delete(link.id);
    if (sessions.get(link.id) === session) sessions.delete(link.id);
    news();
    look();
  }
}

const sessionWith = (id) => {
  const session = sessions.get(id);
  if (!session) throw new Error('gone');
  return session;
};

// endregion

function install() {
  const id = note('sync.id') ?? note('sync.id', randomUUID());
  about = { id, name: hostname().slice(0, 40), kind: 'pc' };
  links = note('sync.links') ?? [];
  answer('sync:start', () => {
    look();
    return told();
  });
  hear('sync:open', (next) => {
    isOpen = next;
    if (!next) meeting?.socket?.destroy();
    look();
  });
  answer('sync:unlink', (peer) => {
    const session = sessions.get(peer);
    session?.channel.send({ k: 'bye' });
    session?.socket.end();
    keep(links.filter((link) => link.id !== peer));
  });
  answer('sync:ask', (peer, text) => sessionWith(peer).ask({ k: 'ask', text }));
  hear('sync:say', (peer, text) => sessions.get(peer)?.channel.send({ k: 'tell', text }));
  answer('sync:fetch', (peer, trackId) => sessionWith(peer).ask({ k: 'file', track: trackId }));
}

/** A hidden window looks for the phone less often. */
function setSeen(next) {
  if (isSeen === next || !about) return;
  isSeen = next;
  if (isSeen) look();
}

module.exports = { install, setSeen };
