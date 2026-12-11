'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('catalog',{
  config:()=>ipcRenderer.invoke('catalog:config'),
  setToken:value=>ipcRenderer.invoke('catalog:token',value),
  tmdb:(route,params={})=>ipcRenderer.invoke('catalog:tmdb',route,params),
  openPrime:()=>ipcRenderer.invoke('catalog:prime'),
  external:url=>ipcRenderer.invoke('catalog:external',url)
});
