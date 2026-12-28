const { app, BrowserWindow, protocol, session } = require('electron');

const isDev = !app.isPackaged;
// Checks run beside the real app and must not touch its music and lists.
if (process.env.HOLY_PROFILE) app.setPath('userData', process.env.HOLY_PROFILE);
else app.setPath('userData', require('path').join(app.getPath('appData'), 'Holy'));

app.setAppUserModelId('io.github.liximiya.holy');
// Music starts by itself after a click in the tray or on a media key.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// In a hidden window the clocks go once a second, which costs nothing. Once a minute would be too late for the next song.
app.commandLine.appendSwitch('disable-features', 'IntensiveWakeUpThrottling');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'holy',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true },
  },
  {
    scheme: 'holy-audio',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
  {
    scheme: 'holy-file',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  const window = require('./window');
  const { open } = require('./open');

  app.on('second-instance', (_, argv) => {
    window.show();
    open(argv.slice(1));
  });

  app.whenReady().then(async () => {
    require('./protocols').install();
    require('./database').install();
    require('./network').install();
    require('./audio').install();
    require('./music').install();
    require('./files').install();
    require('./system').install();
    require('./updates').install();
    require('./sync').install();
    const { comesBackHidden } = require('./updates');
    // Nothing here asks for a camera or a place on the map.
    const allowed = ['clipboard-read', 'clipboard-sanitized-write', 'fullscreen'];
    session.defaultSession.setPermissionRequestHandler((_, name, decide) => decide(allowed.includes(name)));
    session.defaultSession.setPermissionCheckHandler((_, name) => allowed.includes(name));
    window.create({ isDev, isHidden: process.argv.includes('--hidden') || comesBackHidden() });
    require('./tray').install();
    require('./discord').install();
    open(process.argv.slice(1));
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) window.create({ isDev });
  });
  app.on('window-all-closed', () => app.quit());
}
