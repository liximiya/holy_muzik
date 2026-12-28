const { ipcMain } = require('electron');

/** Only the page of the app itself is answered: a page of Spotify opened inside of it is somebody else. */
function isOurs(event) {
  const address = event.senderFrame?.url ?? '';
  return address.startsWith('holy://app/') && event.senderFrame === event.sender.mainFrame;
}

/** An answer to `window.holy.ask(name, …)`. */
function answer(name, work) {
  ipcMain.handle(name, (event, ...args) => {
    if (!isOurs(event)) throw new Error('Nobody answers here');
    return work(...args);
  });
}

/** News from the page, without an answer. */
function hear(name, work) {
  ipcMain.on(name, (event, ...args) => {
    if (isOurs(event)) work(...args);
  });
}

/** For the few things that must be known before the first picture. */
function answerAtOnce(name, work) {
  ipcMain.on(name, (event, ...args) => {
    event.returnValue = isOurs(event) ? work(...args) : null;
  });
}

let target = null;
const waiting = [];

/** Who hears the news. What has come before the page is ready waits for it. */
function setTarget(contents) {
  target = contents;
}

function tell(name, ...args) {
  if (target && !target.isDestroyed()) target.send(name, ...args);
}

let isReady = false;
/** The same, but nothing is lost if the page is still opening. */
function tellSurely(name, ...args) {
  if (isReady) tell(name, ...args);
  else waiting.push([name, ...args]);
}

function markReady() {
  isReady = true;
  for (const news of waiting.splice(0)) tell(...news);
}

module.exports = { answer, hear, answerAtOnce, tell, tellSurely, setTarget, markReady };
