const { Menu, Tray, app, nativeImage } = require('electron');
const path = require('path');

const { hear, tell } = require('./bridge');
const window = require('./window');

const picture = (name) => nativeImage.createFromPath(path.join(__dirname, '..', 'build', name));
const WORDS = {
  ru: {
    play: 'Играть',
    pause: 'Пауза',
    next: 'Следующая',
    previous: 'Предыдущая',
    like: 'Нравится',
    mini: 'Мини-плеер',
    open: 'Открыть Holy',
    leave: 'Выйти',
  },
  en: {
    play: 'Play',
    pause: 'Pause',
    next: 'Next',
    previous: 'Previous',
    like: 'Like',
    mini: 'Mini player',
    open: 'Open Holy',
    leave: 'Quit',
  },
};

let tray;
let shown = { language: 'ru', title: '', artist: '', isPlaying: false, isLiked: false, part: 0 };

const act = (action) => () => tell('action', action);

function refresh() {
  const { language, title, artist, isPlaying, isLiked, part } = shown;
  const t = WORDS[language] ?? WORDS.en;
  const name = [title, artist].filter(Boolean).join(': ');
  const hasSong = Boolean(title);
  tray.setToolTip(name ? name.slice(0, 120) : 'Holy');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...(hasSong
        ? [{ label: name.slice(0, 60).replace(/&/g, '&&'), enabled: false }, { type: 'separator' }]
        : []),
      { label: isPlaying ? t.pause : t.play, enabled: hasSong, click: act('toggle') },
      { label: t.next, enabled: hasSong, click: act('next') },
      { label: t.previous, enabled: hasSong, click: act('previous') },
      { label: t.like, type: 'checkbox', checked: isLiked, enabled: hasSong, click: act('like') },
      { type: 'separator' },
      {
        label: t.mini,
        enabled: hasSong,
        click: () => {
          window.show();
          act('mini')();
        },
      },
      { label: t.open, click: () => window.show() },
      { label: t.leave, click: () => window.leave() },
    ]),
  );
  const main = window.get();
  if (!main) return;
  main.setTitle(name || 'Holy');
  main.setProgressBar(hasSong && part > 0 ? part : -1, { mode: isPlaying ? 'normal' : 'paused' });
  main.setThumbarButtons(
    hasSong
      ? [
          { tooltip: t.previous, icon: picture('previous.png'), click: act('previous') },
          {
            tooltip: isPlaying ? t.pause : t.play,
            icon: picture(isPlaying ? 'pause.png' : 'play.png'),
            click: act('toggle'),
          },
          { tooltip: t.next, icon: picture('next.png'), click: act('next') },
        ]
      : [],
  );
}

function install() {
  tray = new Tray(picture('tray.png'));
  tray.on('click', () => window.show());
  refresh();
  hear('player:shown', (next) => {
    shown = { ...shown, ...next };
    refresh();
  });
  // Windows forgets these buttons together with the window it has hidden.
  window.get()?.on('show', refresh);
  app.on('before-quit', () => tray.destroy());
}

module.exports = { install };
