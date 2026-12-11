'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  ready: () => ipcRenderer.send('ui:ready'),
  reportError: (message) => ipcRenderer.send('ui:error', String(message ?? '')),
  config: () => ipcRenderer.invoke('app:config'),

  search: (query) => ipcRenderer.invoke('music:search', String(query ?? '')),
  popular: () => ipcRenderer.invoke('music:popular'),
  lyrics: (track) => ipcRenderer.invoke('lyrics:get', track),

  play: (track, list) => ipcRenderer.invoke('player:play', track, list),
  toggle: () => ipcRenderer.invoke('player:toggle'),
  next: () => ipcRenderer.invoke('player:next'),
  previous: () => ipcRenderer.invoke('player:prev'),
  seek: (seconds) => ipcRenderer.invoke('player:seek', Number(seconds) || 0),
  volume: (value) => ipcRenderer.invoke('player:volume', Number(value) || 0),
  mute: () => ipcRenderer.invoke('player:mute'),
  shuffle: () => ipcRenderer.invoke('player:shuffle'),
  repeat: () => ipcRenderer.invoke('player:repeat'),

  toggleFavorite: (track) => ipcRenderer.invoke('library:toggle-favorite', track),
  clearHistory: () => ipcRenderer.invoke('library:clear-history'),

  setKey: (key) => ipcRenderer.invoke('app:set-key', String(key ?? '')),
  setAccent: (accent) => ipcRenderer.invoke('app:set-accent', String(accent ?? '')),
  setTopmost: (value) => ipcRenderer.send('app:set-topmost', Boolean(value)),
  login: () => ipcRenderer.send('app:login'),
  openExternal: (url) => ipcRenderer.send('app:open-external', String(url ?? '')),
  openFolder: () => ipcRenderer.send('app:open-folder'),
  devTools: () => ipcRenderer.send('app:devtools'),

  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  closeWindow: () => ipcRenderer.send('window:close'),

  onConfig: (callback) => ipcRenderer.on('app:config', (_event, value) => callback(value)),
  onPlayer: (callback) => ipcRenderer.on('player:state', (_event, value) => callback(value)),
  onLibrary: (callback) => ipcRenderer.on('library:state', (_event, value) => callback(value)),
  onWindowState: (callback) => ipcRenderer.on('window:state', (_event, value) => callback(value)),
});
