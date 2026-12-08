const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orb', {
  onState: (cb) => ipcRenderer.on('orb-state', (_e, s, lvl) => cb(s, lvl)),
});
