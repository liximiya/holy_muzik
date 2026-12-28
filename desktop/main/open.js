const { existsSync } = require('fs');

const { tellSurely } = require('./bridge');

const SOUND = /\.(mp3|m4a|aac|flac|ogg|opus|wav|webm|mka)$/i;

/** What the app was started with: files of the user, or a link. */
function open(args) {
  const files = args.filter((one) => SOUND.test(one) && existsSync(one));
  if (files.length > 0) tellSurely('open:files', files);
  const link = args
    .map((one) => (one.startsWith('holymuzik://open?url=') ? decodeURIComponent(one.slice(21)) : one))
    .find((one) => /^https:\/\//.test(one));
  if (link) tellSurely('open:text', link);
}

module.exports = { open, SOUND };
