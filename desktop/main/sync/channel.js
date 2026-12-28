const {
  createCipheriv,
  createDecipheriv,
  createECDH,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} = require('crypto');
const { gunzipSync, gzipSync } = require('zlib');

/**
 * How a phone and a computer talk in one network. The other side is written in Kotlin (`Channel.kt`).
 *
 * Every message is its length in four bytes and the message. The first few are plain JSON: there the
 * two find out that they know the same key, or make one. All others are sealed with it, and each
 * side counts its own, so nothing can be read, changed, repeated or left out on the way.
 */
const VERSION = 1;
const TEXT = 1;
const BYTES = 2;
/** Nobody who has not been recognized may send more. */
const PLAIN = 16 * 1024;
const SEALED = 32 * 1024 * 1024;
const DIGITS = 4;

const hmac = (key, ...parts) => {
  const hash = createHmac('sha256', key);
  for (const part of parts) hash.update(part);
  return hash.digest();
};
const isSame = (a, b) => a.length === b.length && timingSafeEqual(a, b);
const bytes = (text) => Buffer.from(String(text ?? ''), 'base64');

/** Reads messages one by one: the next one waits until this one has been dealt with. */
class Reader {
  constructor(socket) {
    this.chunks = socket[Symbol.asyncIterator]();
    this.rest = Buffer.alloc(0);
  }

  async take(length) {
    if (this.rest.length < length) {
      const parts = [this.rest];
      let have = this.rest.length;
      while (have < length) {
        const { value, done } = await this.chunks.next();
        if (done) throw new Error('The connection is closed');
        parts.push(value);
        have += value.length;
      }
      this.rest = Buffer.concat(parts);
    }
    const taken = this.rest.subarray(0, length);
    this.rest = this.rest.subarray(length);
    return taken;
  }

  async message(most) {
    const length = (await this.take(4)).readUInt32BE(0);
    if (length > most) throw new Error('Too long');
    return this.take(length);
  }

  async json() {
    return JSON.parse((await this.message(PLAIN)).toString('utf8'));
  }
}

function write(socket, message) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(message.length);
  socket.write(Buffer.concat([length, message]));
}
const say = (socket, value) => write(socket, Buffer.from(JSON.stringify(value)));

class Channel {
  constructor(socket, reader, { mine, theirs }) {
    Object.assign(this, { socket, reader, mine, theirs, sent: 0n, heard: 0n });
  }

  nonce(count) {
    const nonce = Buffer.alloc(12);
    nonce.writeBigUInt64BE(count, 4);
    return nonce;
  }

  write(kind, body) {
    const cipher = createCipheriv('aes-256-gcm', this.mine, this.nonce(this.sent++));
    write(
      this.socket,
      Buffer.concat([
        cipher.update(Buffer.from([kind])),
        cipher.update(body),
        cipher.final(),
        cipher.getAuthTag(),
      ]),
    );
  }

  send(value) {
    this.write(TEXT, gzipSync(JSON.stringify(value)));
  }

  /** `{ value }` or `{ bytes }`. */
  async next() {
    const message = await this.reader.message(SEALED);
    const cipher = createDecipheriv('aes-256-gcm', this.theirs, this.nonce(this.heard++));
    cipher.setAuthTag(message.subarray(-16));
    const open = Buffer.concat([cipher.update(message.subarray(0, -16)), cipher.final()]);
    const body = open.subarray(1);
    if (open[0] === BYTES) return { bytes: body };
    return { value: JSON.parse(gunzipSync(body, { maxOutputLength: SEALED * 4 }).toString('utf8')) };
  }
}

function keysOf(key, ours, their) {
  return { client: hmac(key, 'client key', ours, their), phone: hmac(key, 'phone key', ours, their) };
}

/** Greets a phone that is already known. Both prove that they have the key and do not say it. */
async function greet(socket, { id, phone, key }) {
  const reader = new Reader(socket);
  const ours = randomBytes(16);
  say(socket, { v: VERSION, id, to: phone, nonce: ours.toString('base64') });
  const answer = await reader.json();
  const their = bytes(answer.nonce);
  const about = [Buffer.from(`${id}|${phone}|`), ours, their];
  if (!isSame(bytes(answer.proof), hmac(key, 'phone', ...about))) throw new Error('Not the phone we know');
  say(socket, { proof: hmac(key, 'client', ...about).toString('base64') });
  const keys = keysOf(key, ours, their);
  return new Channel(socket, reader, { mine: keys.client, theirs: keys.phone });
}

/**
 * Meets a new phone. This side shows a code, and the user types it on the phone. The two compare it
 * digit by digit, each side promising its digit before it sees the other: whoever stands between
 * them has one chance in ten thousand, and learns nothing to try again with.
 */
async function meet(socket, about, onCode) {
  const reader = new Reader(socket);
  const pair = createECDH('prime256v1');
  const ours = pair.generateKeys();
  say(socket, { v: VERSION, link: true, ...about, key: ours.toString('base64') });
  const answer = await reader.json();
  const their = bytes(answer.key);
  const talk = createHash('sha256').update(`${about.id}|${answer.id}|`).update(ours).update(their).digest();
  const key = hmac(pair.computeSecret(their), 'holy', talk);
  const code = String(randomInt(10 ** DIGITS)).padStart(DIGITS, '0');
  onCode(code, answer.name);
  for (const [place, digit] of [...code].entries()) {
    const promise = (side, nonce) => hmac(nonce, side, talk, `${place}${digit}`);
    const nonce = randomBytes(16);
    say(socket, { promise: promise('client', nonce).toString('base64') });
    const promised = bytes((await reader.json()).promise);
    say(socket, { nonce: nonce.toString('base64') });
    const told = bytes((await reader.json()).nonce);
    if (told.length !== 16 || !isSame(promised, promise('phone', told))) throw new Error('Another code');
  }
  // Now both know that nobody stands between them.
  say(socket, { proof: hmac(key, 'client').toString('base64') });
  if (!isSame(bytes((await reader.json()).proof), hmac(key, 'phone'))) throw new Error('Another key');
  return { id: String(answer.id), name: String(answer.name), key };
}

module.exports = { BYTES, Channel, Reader, TEXT, VERSION, greet, hmac, keysOf, meet, say };
