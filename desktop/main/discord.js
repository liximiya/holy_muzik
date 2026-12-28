const { connect } = require('net');

const { hear } = require('./bridge');
const { note } = require('./database');

/**
 * «Listening to …» under the name of the user in Discord. The program itself passes it on: it listens
 * on this computer, and nobody has to sign in anywhere.
 *
 * The number belongs to the application «Holy» on discord.com/developers. It is no secret.
 */
const APPLICATION = process.env.HOLY_DISCORD ?? '1587055671919255686';
const SITE = 'https://holy.liximiya.in';
const SIGN = `${SITE}/img/apple-touch-icon.png`;

const HELLO = 0;
const FRAME = 1;
const PING = 3;
const PONG = 4;
/** Discord takes five changes in twenty seconds. */
const PAUSE = 4000;
/** It may be started later than the music. */
const AGAIN = 30_000;
const LISTENING = 2;
const BY_SONG = 2;

let song = null;
let pipe = null;
let isReady = false;
/** What Discord shows now. */
let shown = null;
let shownAt = 0;
let timer = null;
let triedAt = 0;

const isWanted = () => APPLICATION !== '' && note('discord') !== false;

function write(kind, body) {
  const text = Buffer.from(JSON.stringify(body));
  const head = Buffer.alloc(8);
  head.writeUInt32LE(kind, 0);
  head.writeUInt32LE(text.length, 4);
  pipe?.write(Buffer.concat([head, text]));
}

function open(number = 0) {
  if (number > 9) return;
  const next = connect(process.env.HOLY_DISCORD_PIPE ?? `\\\\?\\pipe\\discord-ipc-${number}`);
  let isOpen = false;
  let rest = Buffer.alloc(0);
  pipe = next;
  next.on('connect', () => {
    isOpen = true;
    write(HELLO, { v: 1, client_id: APPLICATION });
  });
  next.on('data', (bytes) => {
    rest = Buffer.concat([rest, bytes]);
    while (rest.length >= 8) {
      const length = rest.readUInt32LE(4);
      if (rest.length < 8 + length) return;
      const kind = rest.readUInt32LE(0);
      const body = JSON.parse(rest.toString('utf8', 8, 8 + length) || '{}');
      rest = rest.subarray(8 + length);
      if (kind === PING) write(PONG, body);
      else if (body.evt === 'READY') {
        isReady = true;
        show();
      }
    }
  });
  next.on('error', () => undefined);
  next.on('close', () => {
    if (pipe !== next) return;
    pipe = null;
    isReady = false;
    shown = null;
    // Several of them may be open at once, each with a number of its own.
    if (!isOpen && !process.env.HOLY_DISCORD_PIPE) open(number + 1);
  });
}

/** Discord loads pictures only from the network, and not by a long address. */
const isPicture = (url) => /^https:/.test(url ?? '') && url.length < 250;

/** Discord refuses a line of one letter, and one that is too long. */
const line = (text) => (text ? text.slice(0, 120).padEnd(2, '\u2800') : undefined);

function activity() {
  if (!song?.title || !song.isPlaying || !isWanted()) return null;
  const { title, artist, singer, cover, positionMs, durationMs, at, language } = song;
  const start = Math.round(at - positionMs);
  return {
    type: LISTENING,
    // The name of the song stands beside the user, and not the name of the app.
    status_display_type: BY_SONG,
    details: line(title),
    state: line(artist),
    ...(durationMs > 0 && { timestamps: { start, end: start + Math.round(durationMs) } }),
    assets: {
      large_image: isPicture(cover) ? cover : SIGN,
      ...(isPicture(singer?.photo) && { small_image: singer.photo, small_text: line(singer.name) }),
    },
    buttons: [{ label: language === 'en' ? 'Get Holy' : 'Скачать Holy', url: SITE }],
  };
}

/** The clock is inexact: only a real move to another place in the song counts. */
function isShown(next) {
  const words = JSON.stringify({ ...next, timestamps: undefined });
  const [now, before] = [next?.timestamps?.start ?? 0, shown?.start ?? 0];
  return shown !== null && shown.words === words && Math.abs(now - before) < 2500;
}

function show() {
  clearTimeout(timer);
  timer = null;
  const next = activity();
  if (!pipe) {
    if (!next || Date.now() - triedAt < AGAIN) return;
    triedAt = Date.now();
    return open();
  }
  if (!isReady || isShown(next)) return;
  const left = shownAt + PAUSE - Date.now();
  if (left > 0) {
    timer = setTimeout(show, left);
    return;
  }
  shown = { words: JSON.stringify({ ...next, timestamps: undefined }), start: next?.timestamps?.start ?? 0 };
  shownAt = Date.now();
  write(FRAME, {
    cmd: 'SET_ACTIVITY',
    args: { pid: process.pid, activity: next },
    nonce: String(shownAt),
  });
}

function install() {
  hear('player:shown', (news) => {
    song = { ...song, ...news, ...(news.positionMs !== undefined && { at: Date.now() }) };
    // The next song comes a moment after the last one has ended.
    timer ??= setTimeout(show, 700);
  });
  require('electron').app.on('before-quit', () => pipe?.destroy());
}

module.exports = { canShow: APPLICATION !== '', install, show };
