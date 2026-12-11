'use strict';

// Prime Video Desktop — client non officiel avec lecteur intégré.
// Le contenu Prime Video est affiché dans une WebContentsView de la fenêtre.
// Le module Widevine vient de la distribution castlabs (ECS) et est installé
// au premier démarrage via l'API `components`.

const path = require('node:path');
const fs = require('node:fs');
const {
  app,
  BrowserWindow,
  WebContentsView,
  Menu,
  MenuItem,
  ipcMain,
  session,
  shell,
  clipboard,
  screen,
  nativeTheme,
  components,
} = require('electron');

const APP_NAME = 'Prime Video Desktop';
const APP_ID = 'io.github.jfdedit3.primevideo';
const HOME_URL = 'https://www.primevideo.com/';
const CHROME_HEIGHT = 46;
const EVS_URL = 'https://github.com/castlabs/electron-releases/wiki/EVS';

const PARTITION = 'persist:prime';

let win = null;
let site = null;
let ses = null;
let panel = null;
let siteAttached = false;
let saveTimer = null;
let drmProbe = null;
let htmlFullscreen = false;

let settings = {
  alwaysOnTop: false,
  firstRun: true,
  lastUrl: HOME_URL,
};

let windowState = {
  width: 1280,
  height: 820,
  x: null,
  y: null,
  maximized: false,
};

let uiState = {
  title: '',
  canGoBack: false,
  canGoForward: false,
  loading: false,
  topmost: false,
  maximized: false,
  fullscreen: false,
};

const drm = {
  state: 'starting',
  message: '',
  status: null,
};

let dataDir = '';
let settingsPath = '';
let windowStatePath = '';
let lastUrl = HOME_URL;

const smokeOut = readArg('--smoke-out=');

function readArg(prefix) {
  const found = process.argv.find((value) => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

function log(level, message) {
  try {
    const line = `${new Date().toISOString()} [${level}] ${message}\n`;
    fs.mkdirSync(path.join(dataDir, 'logs'), { recursive: true });
    fs.appendFileSync(path.join(dataDir, 'logs', 'desktop.log'), line);
  } catch {
    // Un journal ne doit jamais bloquer l'application.
  }
}

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) {
      return fallback;
    }
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    log('WARN', `Lecture ${path.basename(file)} impossible : ${error.message}`);
    return fallback;
  }
}

function writeJson(file, value) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(value, null, 2));
    fs.renameSync(temp, file);
  } catch (error) {
    log('ERROR', `Écriture ${path.basename(file)} impossible : ${error.message}`);
  }
}

function saveSettings() {
  writeJson(settingsPath, settings);
}

function scheduleSaveWindowState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveWindowState, 400);
}

function saveWindowState() {
  if (!win || win.isFullScreen()) {
    return;
  }

  const maximized = win.isMaximized();
  const state = { ...windowState, maximized };
  if (!maximized) {
    const bounds = win.getBounds();
    state.width = bounds.width;
    state.height = bounds.height;
    state.x = bounds.x;
    state.y = bounds.y;
  }
  windowState = state;
  writeJson(windowStatePath, state);
}

function clampWindowState(state) {
  const displays = screen.getAllDisplays();
  const width = Math.min(Math.max(state.width || 1280, 980), 3840);
  const height = Math.min(Math.max(state.height || 820, 620), 2160);

  if (typeof state.x === 'number' && typeof state.y === 'number') {
    const visible = displays.some((display) => {
      const area = display.workArea;
      return (
        state.x + 120 > area.x &&
        state.x < area.x + area.width - 120 &&
        state.y + 60 > area.y &&
        state.y < area.y + area.height - 60
      );
    });
    if (visible) {
      return { width, height, x: state.x, y: state.y, maximized: Boolean(state.maximized) };
    }
  }

  return { width, height, x: undefined, y: undefined, maximized: Boolean(state.maximized) };
}

function send(channel, payload) {
  if (win && !win.isDestroyed() && win.webContents) {
    win.webContents.send(channel, payload);
  }
}

function statusPayload() {
  return {
    version: app.getVersion(),
    firstRun: settings.firstRun,
    dataDir,
    exeDir: path.dirname(app.getPath('exe')),
    drm,
    probe: drmProbe,
    settings: { alwaysOnTop: settings.alwaysOnTop },
    urls: { evs: EVS_URL, home: HOME_URL },
  };
}

function sendStatus() {
  send('app:status', statusPayload());
}

function sendState() {
  if (!site) {
    uiState = { ...uiState, canGoBack: false, canGoForward: false, loading: false, title: '' };
  } else {
    const wc = site.webContents;
    const history = wc.navigationHistory;
    uiState = {
      ...uiState,
      title: uiState.title,
      canGoBack: history ? history.canGoBack() : wc.canGoBack(),
      canGoForward: history ? history.canGoForward() : wc.canGoForward(),
      loading: wc.isLoading(),
      topmost: settings.alwaysOnTop,
      maximized: win ? win.isMaximized() : false,
      fullscreen: win ? win.isFullScreen() : false,
    };
  }

  if (win) {
    const title = uiState.title ? `${uiState.title} — ${APP_NAME}` : APP_NAME;
    if (win.getTitle() !== title) {
      win.setTitle(title);
    }
  }

  send('ui:state', uiState);
}

function panelPayload(name, extra = {}) {
  return { name, ...statusPayload(), ...extra };
}

function showPanel(name, extra = {}) {
  panel = { name, extra };

  if (site && siteAttached) {
    pausePlayback();
    try {
      win.contentView.removeChildView(site);
      siteAttached = false;
    } catch (error) {
      log('WARN', `Retrait de la vue impossible : ${error.message}`);
    }
  }

  send('ui:panel', panelPayload(name, extra));
}

function hidePanel() {
  panel = null;
  if (site && win && !siteAttached) {
    try {
      win.contentView.addChildView(site);
      siteAttached = true;
    } catch (error) {
      log('WARN', `Ajout de la vue impossible : ${error.message}`);
    }
    layout();
  }
  send('ui:hide');
}

function pausePlayback() {
  if (!site) {
    return;
  }
  site.webContents
    .executeJavaScript(
      '(() => { try { document.querySelectorAll("video").forEach((v) => { try { v.pause(); } catch (e) {} }); } catch (e) {} return true; })()'
    )
    .catch(() => {});
}

function layout() {
  if (!win) {
    return;
  }

  const [width, height] = win.getContentSize();
  const toolbar = htmlFullscreen || win.isFullScreen() ? 0 : CHROME_HEIGHT;

  if (site) {
    site.setBounds({
      x: 0,
      y: toolbar,
      width: Math.max(1, width),
      height: Math.max(1, height - toolbar),
    });
  }
}

function createWindow() {
  const state = clampWindowState(windowState);

  win = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 980,
    minHeight: 620,
    frame: false,
    show: false,
    backgroundColor: '#0f171e',
    title: APP_NAME,
    icon: path.join(__dirname, '..', '..', 'build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  win.once('ready-to-show', () => {
    win.show();
    if (state.maximized) {
      win.maximize();
    }
    layout();
    sendState();
  });

  win.webContents.on('did-finish-load', () => {
    sendStatus();
    sendState();
    if (panel) {
      send('ui:panel', panelPayload(panel.name, panel.extra));
    }
    if (smokeOut) {
      setTimeout(() => {
        try {
          fs.writeFileSync(
            smokeOut,
            JSON.stringify({
              ok: true,
              version: app.getVersion(),
              title: win.getTitle(),
              visible: win.isVisible(),
              chromeLoaded: true,
              width: win.getBounds().width,
              height: win.getBounds().height,
            })
          );
        } catch (error) {
          log('ERROR', `Marqueur de test impossible : ${error.message}`);
        }
        setTimeout(() => app.exit(0), 1200);
      }, 1200);
    }
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') {
      return;
    }
    if (input.key === 'F11') {
      toggleFullscreen();
      event.preventDefault();
    }
    if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
      site?.webContents.reload();
      event.preventDefault();
    }
    if (input.key === 'F12') {
      toggleDevTools();
      event.preventDefault();
    }
  });

  win.on('resize', () => {
    layout();
    sendState();
    scheduleSaveWindowState();
  });
  win.on('move', () => scheduleSaveWindowState());
  win.on('maximize', () => {
    saveWindowState();
    sendState();
    layout();
  });
  win.on('unmaximize', () => {
    saveWindowState();
    sendState();
    layout();
  });
  win.on('enter-full-screen', () => {
    layout();
    sendState();
  });
  win.on('leave-full-screen', () => {
    layout();
    sendState();
  });
  win.on('close', () => saveWindowState());
  win.on('closed', () => {
    win = null;
  });

  win.setMenuBarVisibility(false);
  win.setTitle(APP_NAME);
}

function createSession() {
  ses = session.fromPartition(PARTITION, { cache: true });
  ses.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setSpellCheckerEnabled(false);
}

function createSite() {
  if (site) {
    return;
  }

  site = new WebContentsView({
    webPreferences: {
      session: ses,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  win.contentView.addChildView(site);
  siteAttached = true;

  const wc = site.webContents;
  const chromeVersion = process.versions.chrome || '142.0.0.0';
  wc.setUserAgent(
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`
  );

  configureSite(wc);
  layout();

  wc.loadURL(lastUrl || HOME_URL).catch((error) => {
    log('WARN', `Chargement impossible : ${error.message}`);
  });
}

function configureSite(wc) {
  wc.setWindowOpenHandler(({ url }) => {
    if (isInternalUrl(url)) {
      wc.loadURL(url);
    } else {
      openExternal(url);
    }
    return { action: 'deny' };
  });

  wc.on('will-navigate', (event, url) => {
    if (!/^https?:/i.test(url)) {
      event.preventDefault();
      openExternal(url);
      return;
    }
    if (!isInternalUrl(url)) {
      event.preventDefault();
      openExternal(url);
    }
  });

  wc.on('did-start-loading', () => {
    uiState.loading = true;
    sendState();
  });

  wc.on('did-stop-loading', () => {
    uiState.loading = false;
    lastUrl = wc.getURL() || lastUrl;
    settings.lastUrl = lastUrl;
    saveSettings();
    sendState();
    setTimeout(() => {
      checkDrm().catch(() => {});
    }, 800);
  });

  wc.on('did-navigate', (_event, url) => {
    lastUrl = url;
    uiState.title = wc.getTitle() || uiState.title;
    sendState();
  });

  wc.on('did-navigate-in-page', (_event, url) => {
    lastUrl = url;
    sendState();
  });

  wc.on('page-title-updated', (_event, title) => {
    uiState.title = title || '';
    sendState();
  });

  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) {
      return;
    }
    log('WARN', `Échec de chargement ${errorCode} ${errorDescription} (${validatedURL})`);
    showPanel('error', {
      title: 'Impossible de charger Prime Video',
      message: `${errorDescription} (${errorCode})`,
      detail: validatedURL,
    });
  });

  wc.on('render-process-gone', (_event, details) => {
    log('ERROR', `Processus de rendu arrêté : ${details.reason}`);
    showPanel('error', {
      title: 'Le lecteur intégré s’est arrêté',
      message: `Raison : ${details.reason}`,
      detail: 'Utilisez Réessayer pour recharger la page.',
    });
  });

  wc.on('enter-html-full-screen', () => {
    htmlFullscreen = true;
    setFullscreen(true);
    layout();
    sendState();
  });

  wc.on('leave-html-full-screen', () => {
    htmlFullscreen = false;
    setFullscreen(false);
    layout();
    sendState();
  });

  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') {
      return;
    }

    if (input.key === 'F11') {
      toggleFullscreen();
      event.preventDefault();
    } else if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
      toggleDevTools();
      event.preventDefault();
    } else if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
      wc.reload();
      event.preventDefault();
    } else if (input.alt && input.key === 'ArrowLeft') {
      go('back');
      event.preventDefault();
    } else if (input.alt && input.key === 'ArrowRight') {
      go('forward');
      event.preventDefault();
    } else if (input.key === 'Escape' && !htmlFullscreen && win?.isFullScreen()) {
      setFullscreen(false);
      event.preventDefault();
    }
  });

  wc.on('context-menu', (_event, params) => {
    const menu = new Menu();
    if (params.isEditable) {
      menu.append(new MenuItem({ role: 'undo', label: 'Annuler' }));
      menu.append(new MenuItem({ role: 'redo', label: 'Rétablir' }));
      menu.append(new MenuItem({ type: 'separator' }));
      menu.append(new MenuItem({ role: 'cut', label: 'Couper' }));
      menu.append(new MenuItem({ role: 'copy', label: 'Copier' }));
      menu.append(new MenuItem({ role: 'paste', label: 'Coller' }));
      menu.append(new MenuItem({ role: 'selectAll', label: 'Tout sélectionner' }));
    } else if (params.selectionText) {
      menu.append(new MenuItem({ role: 'copy', label: 'Copier' }));
    }

    if (menu.items.length > 0) {
      menu.append(new MenuItem({ type: 'separator' }));
    }

    menu.append(new MenuItem({ label: 'Reculer', click: () => go('back') }));
    menu.append(new MenuItem({ label: 'Avancer', click: () => go('forward') }));
    menu.append(new MenuItem({ label: 'Recharger', click: () => wc.reload() }));
    menu.append(new MenuItem({ type: 'separator' }));
    menu.append(new MenuItem({ label: 'Outils de développement', click: () => toggleDevTools() }));
    menu.popup({ window: win });
  });
}

function go(action) {
  if (!site) {
    return;
  }

  const wc = site.webContents;
  const history = wc.navigationHistory;

  switch (action) {
    case 'back':
      if (history ? history.canGoBack() : wc.canGoBack()) {
        history ? history.goBack() : wc.goBack();
      }
      break;
    case 'forward':
      if (history ? history.canGoForward() : wc.canGoForward()) {
        history ? history.goForward() : wc.goForward();
      }
      break;
    case 'reload':
      wc.reload();
      break;
    case 'stop':
      wc.stop();
      break;
    case 'home':
      wc.loadURL(HOME_URL);
      break;
    default:
      break;
  }
}

function isInternalUrl(value) {
  try {
    const { hostname, protocol } = new URL(value);
    if (protocol !== 'https:' && protocol !== 'http:') {
      return false;
    }
    return (
      /(^|\.)primevideo\.com$/i.test(hostname) ||
      /(^|\.)amazon\.[a-z.]+$/i.test(hostname) ||
      /(^|\.)amazonvideo\.com$/i.test(hostname)
    );
  } catch {
    return false;
  }
}

function openExternal(url) {
  if (!/^https?:/i.test(url) && !/^mailto:/i.test(url)) {
    return;
  }

  shell.openExternal(url).catch((error) => log('WARN', `Ouverture externe impossible : ${error.message}`));
}

function toggleFullscreen() {
  if (!win) {
    return;
  }

  if (htmlFullscreen) {
    site?.webContents.executeJavaScript('document.exitFullscreen().catch(() => {})').catch(() => {});
    return;
  }

  setFullscreen(!win.isFullScreen());
}

function setFullscreen(value) {
  if (!win) {
    return;
  }

  win.setFullScreen(value);
  uiState.fullscreen = value;
  layout();
  sendState();
}

function toggleDevTools() {
  if (!site) {
    return;
  }

  const wc = site.webContents;
  if (wc.isDevToolsOpened()) {
    wc.closeDevTools();
  } else {
    wc.openDevTools({ mode: 'detach' });
  }
}

async function checkDrm() {
  if (!site) {
    drmProbe = null;
    return drmProbe;
  }

  const script = `
    (async () => {
      const result = { widevine: false, playready: false, robustness: null, error: null, secureContext: window.isSecureContext };
      const configs = [
        [{
          initDataTypes: ['cenc'],
          audioCapabilities: [{ contentType: 'audio/mp4;codecs="mp4a.40.2"', robustness: 'SW_SECURE_CRYPTO' }],
          videoCapabilities: [{ contentType: 'video/mp4;codecs="avc1.42E01E"', robustness: 'SW_SECURE_CRYPTO' }]
        }],
        [{
          initDataTypes: ['cenc'],
          audioCapabilities: [{ contentType: 'audio/mp4;codecs="mp4a.40.2"' }],
          videoCapabilities: [{ contentType: 'video/mp4;codecs="avc1.42E01E"' }]
        }]
      ];
      if (!navigator.requestMediaKeySystemAccess) {
        result.error = 'EME indisponible';
        return result;
      }
      for (const config of configs) {
        try {
          const access = await navigator.requestMediaKeySystemAccess('com.widevine.alpha', config);
          const configuration = access.getConfiguration();
          result.widevine = true;
          result.robustness = configuration.videoCapabilities && configuration.videoCapabilities[0]
            ? configuration.videoCapabilities[0].robustness || 'default'
            : 'default';
          break;
        } catch (error) {
          result.error = String(error && error.message ? error.message : error);
        }
      }
      try {
        await navigator.requestMediaKeySystemAccess('com.microsoft.playready', configs[1]);
        result.playready = true;
      } catch {}
      return result;
    })()
  `;

  try {
    drmProbe = await site.webContents.executeJavaScript(script, true);
    log('INFO', `Widevine: ${drmProbe?.widevine ? 'oui' : 'non'} (${drmProbe?.robustness || 'n/a'})`);
  } catch (error) {
    drmProbe = { widevine: false, playready: false, error: String(error.message || error) };
    log('WARN', `Sonde DRM impossible : ${error.message}`);
  }

  sendStatus();
  return drmProbe;
}

async function preparePlayback() {
  sendStatus();

  if (smokeOut) {
    return;
  }

  try {
    drm.state = 'installing';
    sendStatus();
    await components.whenReady();
    drm.state = 'ready';
    drm.status = typeof components.status === 'function' ? components.status() : null;
    log('INFO', 'Module Widevine prêt');
  } catch (error) {
    drm.state = 'error';
    drm.message = String(error && error.message ? error.message : error);
    log('ERROR', `Installation Widevine impossible : ${drm.message}`);
  }

  sendStatus();

  if (drm.state === 'error') {
    showPanel('drm', { message: drm.message });
    return;
  }

  if (settings.firstRun) {
    showPanel('welcome');
  } else {
    startSite();
  }
}

function startSite() {
  panel = null;
  send('ui:hide');

  if (!site) {
    createSite();
  } else if (!siteAttached) {
    hidePanel();
  }

  settings.firstRun = false;
  saveSettings();

  sendStatus();
  sendState();
}

async function resetSession() {
  try {
    if (site) {
      if (siteAttached) {
        try {
          win.contentView.removeChildView(site);
        } catch {}
        siteAttached = false;
      }
      site.webContents.close();
      site = null;
    }

    await ses.clearStorageData();
    await ses.clearCache();
    settings.lastUrl = HOME_URL;
    settings.firstRun = false;
    lastUrl = HOME_URL;
    saveSettings();
    createSite();
    hidePanel();
    sendStatus();
    return { ok: true };
  } catch (error) {
    log('ERROR', `Réinitialisation impossible : ${error.message}`);
    return { ok: false, message: String(error.message || error) };
  }
}

function registerIpc() {
  ipcMain.on('nav:go', (_event, action) => go(String(action)));
  ipcMain.on('window:minimize', () => win?.minimize());
  ipcMain.on('window:toggle-maximize', () => {
    if (!win || win.isFullScreen()) {
      return;
    }
    win.isMaximized() ? win.unmaximize() : win.maximize();
    sendState();
  });
  ipcMain.on('window:close', () => win?.close());
  ipcMain.on('app:start', () => startSite());
  ipcMain.on('app:continue-anyway', () => startSite());
  ipcMain.on('app:retry', () => {
    if (site) {
      hidePanel();
      site.webContents.reload();
    } else {
      startSite();
    }
  });
  ipcMain.on('app:open-settings', () => showPanel('settings'));
  ipcMain.on('ui:close-panel', () => {
    if (site) {
      hidePanel();
    } else if (settings.firstRun) {
      showPanel('welcome');
    } else {
      hidePanel();
    }
  });
  ipcMain.on('app:set-topmost', (_event, value) => {
    settings.alwaysOnTop = Boolean(value);
    saveSettings();
    win?.setAlwaysOnTop(settings.alwaysOnTop);
    sendState();
  });
  ipcMain.on('app:copy', (_event, text) => {
    clipboard.writeText(String(text ?? ''));
  });
  ipcMain.on('app:open-folder', () => {
    shell.openPath(dataDir).catch(() => {});
  });
  ipcMain.on('app:open-external', (_event, url) => openExternal(String(url ?? '')));
  ipcMain.on('app:devtools', () => toggleDevTools());
  ipcMain.on('app:quit', () => app.quit());

  ipcMain.handle('app:config', () => statusPayload());
  ipcMain.handle('app:check-drm', async () => ({
    probe: await checkDrm(),
    status: statusPayload(),
  }));
  ipcMain.handle('app:reset-session', () => resetSession());
}

app.setName(APP_NAME);
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) {
        win.restore();
      }
      win.show();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    nativeTheme.themeSource = 'dark';
    dataDir = app.getPath('userData');
    settingsPath = path.join(dataDir, 'settings.json');
    windowStatePath = path.join(dataDir, 'window-state.json');

    settings = { ...settings, ...readJson(settingsPath, {}) };
    windowState = { ...windowState, ...readJson(windowStatePath, {}) };
    lastUrl = settings.lastUrl || HOME_URL;

    Menu.setApplicationMenu(null);
    createSession();
    createWindow();
    registerIpc();
    if (settings.alwaysOnTop) {
      win.setAlwaysOnTop(true);
    }

    win.once('ready-to-show', () => {
      sendStatus();
      send('ui:panel', panelPayload('splash'));
      panel = { name: 'splash', extra: {} };
    });

    preparePlayback();
  });

  app.on('before-quit', () => {
    clearTimeout(saveTimer);
    saveWindowState();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
