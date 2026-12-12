// What the page may ask the desktop shell to do.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('puenteDesktop', {
  platform: process.platform,
  setStatus: (status) => ipcRenderer.send('status', status),
  getLogin: () => ipcRenderer.invoke('login:get'),
  setLogin: (on) => ipcRenderer.invoke('login:set', on),
  loginSubscription: (provider) => ipcRenderer.invoke('subscription:login', provider),
  playSound: (name) => ipcRenderer.send('sound', String(name)),
});

window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.dataset.desktop = process.platform;
});
