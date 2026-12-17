const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('antigravitySpaceWindow', {
  minimize: () => ipcRenderer.send('antigravity-space:minimize'),
  toggleMaximize: () => ipcRenderer.send('antigravity-space:toggle-maximize'),
  close: () => ipcRenderer.send('antigravity-space:close'),
});
