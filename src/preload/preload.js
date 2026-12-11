'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  go: (action) => ipcRenderer.send('nav:go', action),
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  closeWindow: () => ipcRenderer.send('window:close'),
  start: () => ipcRenderer.send('app:start'),
  continueAnyway: () => ipcRenderer.send('app:continue-anyway'),
  skipDrm: () => ipcRenderer.send('app:skip-drm'),
  restart: () => ipcRenderer.send('app:restart'),
  openLogs: () => ipcRenderer.send('app:open-logs'),
  retry: () => ipcRenderer.send('app:retry'),
  openSettings: () => ipcRenderer.send('app:open-settings'),
  closePanel: () => ipcRenderer.send('ui:close-panel'),
  setTopmost: (value) => ipcRenderer.send('app:set-topmost', Boolean(value)),
  copy: (text) => ipcRenderer.send('app:copy', String(text ?? '')),
  openFolder: () => ipcRenderer.send('app:open-folder'),
  openExternal: (url) => ipcRenderer.send('app:open-external', String(url ?? '')),
  devTools: () => ipcRenderer.send('app:devtools'),
  quit: () => ipcRenderer.send('app:quit'),
  config: () => ipcRenderer.invoke('app:config'),
  checkDrm: () => ipcRenderer.invoke('app:check-drm'),
  resetSession: () => ipcRenderer.invoke('app:reset-session'),
  onState: (callback) => ipcRenderer.on('ui:state', (_event, value) => callback(value)),
  onStatus: (callback) => ipcRenderer.on('app:status', (_event, value) => callback(value)),
  onPanel: (callback) => ipcRenderer.on('ui:panel', (_event, value) => callback(value)),
  onHide: (callback) => ipcRenderer.on('ui:hide', () => callback()),
  onToast: (callback) => ipcRenderer.on('ui:toast', (_event, value) => callback(value)),
});
