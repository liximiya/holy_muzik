const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('holy', {
  ask: (name, ...args) => ipcRenderer.invoke(name, ...args),
  tell: (name, ...args) => ipcRenderer.send(name, ...args),
  askAtOnce: (name, ...args) => ipcRenderer.sendSync(name, ...args),
  on: (name, listener) => {
    const hear = (_, ...args) => listener(...args);
    ipcRenderer.on(name, hear);
    return () => ipcRenderer.removeListener(name, hear);
  },
  /** Where a file dropped on the window lies. */
  pathOf: (file) => webUtils.getPathForFile(file),
});
