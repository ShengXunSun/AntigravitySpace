const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('antigravityToast', {
  sendAction: (token, action) => {
    if (typeof token !== 'string' || typeof action !== 'string') return;
    ipcRenderer.send('antigravity-space:toast-action', { token, action });
  },
});
