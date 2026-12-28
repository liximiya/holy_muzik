/// <reference types="node" />
import { createECDH, createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer, connect, type AddressInfo, type Server, type Socket } from 'node:net';

import { afterEach, expect, it } from 'vitest';

interface Lines {
  json(): Promise<Record<string, string>>;
}
interface Talk {
  send(value: object): void;
  write(kind: number, body: Buffer): void;
  next(): Promise<{ value?: unknown; bytes?: Buffer }>;
}
interface Desktop {
  BYTES: number;
  Channel: new (socket: Socket, reader: Lines, keys: { mine: Buffer; theirs: Buffer }) => Talk;
  Reader: new (socket: Socket) => Lines;
  greet(socket: Socket, who: { id: string; phone: string; key: Buffer }): Promise<Talk>;
  meet(
    socket: Socket,
    about: { id: string; name: string; kind: string },
    onCode: (code: string) => void,
  ): Promise<{ id: string; key: Buffer }>;
  hmac(key: Buffer, ...parts: (string | Buffer)[]): Buffer;
  keysOf(key: Buffer, client: Buffer, phone: Buffer): { client: Buffer; phone: Buffer };
  say(socket: Socket, value: object): void;
}
const { BYTES, Channel, Reader, greet, hmac, keysOf, meet, say } = createRequire(import.meta.url)(
  '../desktop/main/sync/channel.js',
) as Desktop;

let server: Server;
afterEach(() => server.close());

/** A phone, as `Channel.kt` is one, and the socket of whoever comes to it. */
async function phoneThat(work: (socket: Socket, reader: Lines) => Promise<void>): Promise<Socket> {
  server = createServer((socket) => {
    socket.on('error', () => undefined);
    work(socket, new Reader(socket)).catch(() => socket.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const socket = connect((server.address() as AddressInfo).port, '127.0.0.1');
  socket.on('error', () => undefined);
  return socket;
}

const text = (bytes: Buffer) => bytes.toString('base64');
const bytes = (value: string | undefined) => Buffer.from(value ?? '', 'base64');

/** The other half of `meet`. Resolves with its key, or never if the code is wrong. */
function meeting(codeOf: () => string, onKey: (key: Buffer) => void) {
  return async (socket: Socket, reader: Lines) => {
    const hello = await reader.json();
    const pair = createECDH('prime256v1');
    const ours = pair.generateKeys();
    say(socket, { id: 'phone', name: 'Phone', key: text(ours) });
    const their = bytes(hello.key);
    const talk = createHash('sha256').update(`${hello.id}|phone|`).update(their).update(ours).digest();
    const key = hmac(pair.computeSecret(their), 'holy', talk);
    await new Promise((resolve) => setTimeout(resolve, 20));
    for (const [place, digit] of [...codeOf()].entries()) {
      const { promise } = await reader.json();
      const own = randomBytes(16);
      say(socket, { promise: text(hmac(own, 'phone', talk, `${place}${digit}`)) });
      const { nonce } = await reader.json();
      if (text(hmac(bytes(nonce), 'client', talk, `${place}${digit}`)) !== promise) throw new Error('Wrong');
      say(socket, { nonce: text(own) });
    }
    await reader.json();
    say(socket, { proof: text(hmac(key, 'phone')) });
    onKey(key);
  };
}

const about = { id: 'pc', name: 'PC', kind: 'pc' };

it('makes one key on both sides out of the right code', async () => {
  let code = '';
  let there = Buffer.alloc(0);
  const socket = await phoneThat(
    meeting(
      () => code,
      (key) => (there = Buffer.from(key)),
    ),
  );
  const phone = await meet(socket, about, (next) => (code = next));
  expect(code).toMatch(/^\d{4}$/);
  expect(phone.id).toBe('phone');
  expect(phone.key.equals(there)).toBe(true);
});

it('makes none out of a wrong one', async () => {
  let code = '';
  const wrong = () => code.slice(0, 3) + String((Number(code[3]) + 1) % 10);
  const socket = await phoneThat(meeting(wrong, () => expect.unreachable()));
  await expect(meet(socket, about, (next) => (code = next))).rejects.toThrow();
});

/** The other half of `greet`. */
function greeting(key: Buffer, onTalk: (talk: Talk) => Promise<void>) {
  return async (socket: Socket, reader: Lines) => {
    const { id, nonce } = await reader.json();
    const ours = randomBytes(16);
    const words = [Buffer.from(`${id}|phone|`), bytes(nonce), ours];
    say(socket, { nonce: text(ours), proof: text(hmac(key, 'phone', ...words)) });
    const { proof } = await reader.json();
    if (proof !== text(hmac(key, 'client', ...words))) throw new Error('Wrong');
    const keys = keysOf(key, bytes(nonce), ours);
    await onTalk(new Channel(socket, reader, { mine: keys.phone, theirs: keys.client }));
  };
}

it('carries words and files between those who know the key', async () => {
  const key = randomBytes(32);
  const file = randomBytes(300_000);
  const socket = await phoneThat(
    greeting(key, async (talk) => {
      expect((await talk.next()).value).toEqual({ k: 'ask', text: 'привет' });
      talk.write(BYTES, file);
      talk.send({ k: 'answer' });
    }),
  );
  const talk = await greet(socket, { id: 'pc', phone: 'phone', key });
  talk.send({ k: 'ask', text: 'привет' });
  expect((await talk.next()).bytes?.equals(file)).toBe(true);
  expect((await talk.next()).value).toEqual({ k: 'answer' });
});

it('does not talk to somebody who only says that they are the phone', async () => {
  const socket = await phoneThat(greeting(randomBytes(32), () => Promise.reject(new Error('Never'))));
  await expect(greet(socket, { id: 'pc', phone: 'phone', key: randomBytes(32) })).rejects.toThrow();
});
