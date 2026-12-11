'use strict';
const { BrowserWindow, ipcMain, shell, safeStorage } = require('electron');
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
let windowRef;
let token = '';
let registered = false;
function tokenFile() { return path.join(app.getPath('userData'), 'tmdb-token.bin'); }
function restoreToken() {
  token = process.env.TMDB_ACCESS_TOKEN || '';
  if (!token && safeStorage.isEncryptionAvailable()) {
    try { token = safeStorage.decryptString(fs.readFileSync(tokenFile())); } catch {}
  }
}
function allowedRoute(route) {
  return typeof route === 'string' && /^(trending\/(movie|tv)\/week|discover\/(movie|tv)|search\/(movie|tv)|(?:movie|tv)\/[1-9]\d*(?:\/watch\/providers)?|tv\/[1-9]\d*\/season\/\d+)$/.test(route);
}
async function tmdb(route, params) {
  if (!allowedRoute(route)) throw new Error('Route TMDB invalide.');
  if (!token) throw new Error('Configurez votre jeton TMDB dans les paramètres.');
  const url = new URL('https://api.themoviedb.org/3/' + route);
  url.searchParams.set('language', 'fr-FR');
  const keys = new Set(['query','page','watch_region','with_watch_providers','with_watch_monetization_types','sort_by','include_adult']);
  for (const [k,v] of Object.entries(params || {})) {
    if (keys.has(k) && typeof v === 'string' && v.length <= 250) url.searchParams.set(k,v);
  }
  url.searchParams.set('include_adult','false');
  const response = await fetch(url, {headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(15000),redirect:'error'});
  if (!response.ok) throw new Error('TMDB : HTTP '+response.status);
  return response.json();
}
function openCatalog({openPrime, smokeOut}) {
  if (windowRef && !windowRef.isDestroyed()) { windowRef.show(); windowRef.focus(); return windowRef; }
  restoreToken();
  if (!registered) {
    registered = true;
    const guard = (fn) => (event,...args) => {
      if (!windowRef || event.sender !== windowRef.webContents || event.senderFrame !== windowRef.webContents.mainFrame) throw new Error('IPC interdit');
      return fn(...args);
    };
    ipcMain.handle('catalog:config',guard(()=>({hasToken:!!token,canSave:safeStorage.isEncryptionAvailable()})));
    ipcMain.handle('catalog:token',guard(async(value)=>{
      if(typeof value !== 'string' || value.length > 4096 || /[\r\n]/.test(value)) throw new Error('Jeton invalide.');
      const previous = token;
      token = value.trim();
      try {
        if(token) await tmdb('trending/movie/week',{});
        if(token && safeStorage.isEncryptionAvailable()) fs.writeFileSync(tokenFile(),safeStorage.encryptString(token));
        if(!token) fs.rmSync(tokenFile(),{force:true});
      } catch(error) { token=previous; throw error; }
      return {hasToken:!!token};
    }));
    ipcMain.handle('catalog:tmdb',guard(tmdb));
    ipcMain.handle('catalog:prime',guard(()=>{openPrime(); return true;}));
    ipcMain.handle('catalog:external',guard(async(value)=>{
      const url=new URL(value);
      if(url.protocol!=='https:' || !['www.themoviedb.org','themoviedb.org','www.justwatch.com','developer.themoviedb.org','peach.blender.org'].includes(url.hostname) || url.username || url.password) throw new Error('Lien non autorisé.');
      await shell.openExternal(url.href);
    }));
  }
  windowRef=new BrowserWindow({width:1360,height:850,minWidth:800,minHeight:600,show:false,backgroundColor:'#09111d',title:'Prime Video Desktop',icon:path.join(__dirname,'../../build/icon.ico'),webPreferences:{preload:path.join(__dirname,'../preload/catalog.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,partition:'persist:prime-catalog'}});
  const w=windowRef;
  w.setMenuBarVisibility(false);
  w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  w.webContents.on('will-navigate',e=>e.preventDefault());
  w.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  w.webContents.session.setPermissionCheckHandler(()=>false);
  w.webContents.on('before-input-event',(event,input)=>{
    if(input.type==='keyDown'&&input.key==='F11'){w.setFullScreen(!w.isFullScreen());event.preventDefault();}
  });
  w.once('ready-to-show',()=>w.show());
  w.on('closed',()=>{if(windowRef===w)windowRef=null;});
  w.loadFile(path.join(__dirname,'../renderer/catalog/index.html')).catch(console.error);
  if(smokeOut) {
    w.webContents.once('did-finish-load',async()=>{
      try {
        const ready=await w.webContents.executeJavaScript('new Promise(resolve=>{let n=0;const timer=setInterval(()=>{if(document.body.dataset.ready==="true"||++n>100){clearInterval(timer);resolve(document.body.dataset.ready==="true");}},100);})');
        fs.writeFileSync(smokeOut,JSON.stringify({ok:ready,visible:w.isVisible(),chromeLoaded:ready,panel:'catalog',version:app.getVersion()}));
        app.exit(ready?0:1);
      } catch(error){console.error(error);app.exit(1);}
    });
  }
  return w;
}
module.exports={openCatalog,allowedRoute};
