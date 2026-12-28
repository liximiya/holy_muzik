const { BrowserWindow, app, screen, session, shell } = require('electron');
const path = require('path');

const { hear, setTarget, tell, markReady } = require('./bridge');
const { note } = require('./database');

/** As high as the buttons of the window: the page leaves so much room for them. */
const BAR = 36;
const LEAST = { width: 420, height: 560 };
const MINI = { width: 348, height: 132 };
const COLOR = '#0B090C';
const SIGN_IN = 'sign-in';

let main = null;
let isLeaving = false;
/** Where the window was before it became small. */
let large = null;

function whereItWas() {
  const place = note('place');
  if (!place) return { width: 1280, height: 800 };
  // The screen it stood on may be gone.
  const isSeen = screen
    .getAllDisplays()
    .some(
      ({ workArea: area }) =>
        place.x < area.x + area.width - 80 &&
        place.x + place.width > area.x + 80 &&
        place.y < area.y + area.height - 40 &&
        place.y >= area.y - 10,
    );
  return isSeen ? place : { width: place.width, height: place.height };
}

let noting;
function notePlace() {
  clearTimeout(noting);
  noting = setTimeout(() => {
    if (!main || main.isDestroyed() || large) return;
    note('place', { ...main.getNormalBounds(), isMaximized: main.isMaximized() });
  }, 400);
}

function create({ isDev, isHidden = false }) {
  const { isMaximized, ...bounds } = whereItWas();
  main = new BrowserWindow({
    ...bounds,
    minWidth: LEAST.width,
    minHeight: LEAST.height,
    show: false,
    title: 'Holy',
    backgroundColor: COLOR,
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#FFFFFF', height: BAR },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      webviewTag: true,
      spellcheck: false,
      // A window that is hidden or covered paints nothing. The music does not need it to.
      backgroundThrottling: true,
    },
  });
  main.removeMenu();
  setTarget(main.webContents);
  let isShown = false;
  const appear = () => {
    if (isShown || isHidden) return;
    isShown = true;
    if (isMaximized) main.maximize();
    main.show();
  };
  main.once('ready-to-show', appear);

  const seen = () => {
    tell('window:seen', isSeen());
    require('./sync').setSeen(isSeen());
  };
  for (const event of ['show', 'hide', 'minimize', 'restore']) main.on(event, seen);
  // A window that was never shown would take itself for a seen one.
  main.webContents.on('did-finish-load', seen);
  main.on('focus', () => tell('window:focus', true));
  main.on('blur', () => tell('window:focus', false));
  for (const event of ['resize', 'move', 'maximize', 'unmaximize']) main.on(event, notePlace);
  main.on('app-command', (_, command) => {
    if (command === 'browser-backward') tell('window:back');
  });
  main.on('close', (event) => {
    if (isLeaving || note('tray') === false) return;
    event.preventDefault();
    if (large) shrink(false);
    main.hide();
  });
  main.on('closed', () => {
    main = null;
    app.quit();
  });

  const { webContents } = main;
  webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  webContents.on('will-navigate', (event) => {
    if (!event.url.startsWith('holy://app/')) event.preventDefault();
  });
  // The page for signing in to a music service: only a page, with no way into the app.
  webContents.on('will-attach-webview', (event, preferences, { partition, src }) => {
    delete preferences.preload;
    Object.assign(preferences, { nodeIntegration: false, contextIsolation: true, sandbox: true });
    if (partition !== SIGN_IN || !/^(about:blank$|https:)/.test(src)) event.preventDefault();
  });
  webContents.on('did-attach-webview', (_, page) => {
    page.setWindowOpenHandler(() => ({ action: 'deny' }));
    const onlyWeb = (event) => {
      if (!event.url.startsWith('https:')) event.preventDefault();
    };
    page.on('will-navigate', onlyWeb);
    page.on('will-redirect', onlyWeb);
    // Nobody stays signed in after the page is closed.
    page.once('destroyed', () => void session.fromPartition(SIGN_IN).clearStorageData());
  });
  webContents.on('render-process-gone', () => webContents.reload());
  if (isDev) {
    webContents.on('before-input-event', (_, { type, key }) => {
      if (type === 'keyDown' && key === 'F12') webContents.toggleDevTools();
    });
  }
  void main.loadURL('holy://app/');
}

/** Only the song, above all other windows. */
function shrink(isSmall) {
  if (!main || isSmall === (large !== null)) return;
  if (isSmall) {
    large = { bounds: main.getNormalBounds(), isMaximized: main.isMaximized() };
    if (large.isMaximized) main.unmaximize();
    const area = screen.getDisplayMatching(large.bounds).workArea;
    const corner = note('corner') ?? {
      x: area.x + area.width - MINI.width - 20,
      y: area.y + area.height - MINI.height - 20,
    };
    main.setMinimumSize(MINI.width, MINI.height);
    main.setResizable(false);
    main.setBounds({ ...corner, ...MINI });
    main.setAlwaysOnTop(true, 'floating');
    main.setTitleBarOverlay({ height: 1, color: '#00000000', symbolColor: '#00000000' });
  } else {
    const { x, y } = main.getBounds();
    note('corner', { x, y });
    const { bounds, isMaximized } = large;
    main.setAlwaysOnTop(false);
    main.setResizable(true);
    main.setMinimumSize(LEAST.width, LEAST.height);
    main.setBounds(bounds);
    if (isMaximized) main.maximize();
    main.setTitleBarOverlay({ height: BAR, color: '#00000000', symbolColor: '#FFFFFF' });
    large = null;
  }
  tell('window:mini', isSmall);
}

function show() {
  if (!main) return;
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
}

function leave() {
  isLeaving = true;
  app.quit();
}

app.on('before-quit', () => (isLeaving = true));

hear('window:mini', (isSmall) => shrink(isSmall));
hear('window:full', () => main?.setFullScreen(!main.isFullScreen()));
hear('window:hide', () => main?.close());
hear('window:ready', markReady);

const isSeen = () => Boolean(main?.isVisible() && !main.isMinimized());

module.exports = { create, show, leave, isSeen, get: () => main };
