const { app, globalShortcut } = require('electron');
const { cpus, totalmem, release } = require('os');

const { answer, answerAtOnce, tell } = require('./bridge');
const { note } = require('./database');
const discord = require('./discord');

/** They work while another program is in front. The media keys are taken care of by Windows itself. */
const EVERYWHERE = {
  'Control+Alt+Space': 'toggle',
  'Control+Alt+Right': 'next',
  'Control+Alt+Left': 'previous',
  'Control+Alt+Up': 'louder',
  'Control+Alt+Down': 'quieter',
  'Control+Alt+L': 'like',
  'Control+Alt+M': 'mini',
};

function holdKeys(isWanted) {
  globalShortcut.unregisterAll();
  if (!isWanted) return;
  for (const [keys, action] of Object.entries(EVERYWHERE)) {
    globalShortcut.register(keys, () => tell('action', action));
  }
}

const choices = () => ({
  tray: note('tray') !== false,
  keys: note('keys') !== false,
  ...(discord.canShow && { discord: note('discord') !== false }),
  start: app.isPackaged && app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
});

function choose(name, value) {
  if (name === 'start') app.setLoginItemSettings({ openAtLogin: value, args: ['--hidden'] });
  else note(name, value);
  if (name === 'keys') holdKeys(value);
  if (name === 'discord') discord.show();
  return choices();
}

/** The app starts together with Windows until it is told not to. It is asked for once: the choice belongs to the user. */
function startWithWindows() {
  if (!app.isPackaged || process.env.HOLY_PROFILE || note('started')) return;
  choose('start', true);
  note('started', true);
}

function install() {
  startWithWindows();
  answerAtOnce('system:device', () => ({
    ramMb: Math.round(totalmem() / 1024 / 1024),
    cores: cpus().length,
    version: app.getVersion(),
    system: release(),
  }));
  answer('system:choices', choices);
  answer('system:choose', choose);
  holdKeys(choices().keys);
  app.on('will-quit', () => globalShortcut.unregisterAll());
}

module.exports = { install };
