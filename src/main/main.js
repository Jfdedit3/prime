'use strict';

// Prime Video Desktop — client non officiel avec lecteur intégré.
// Le contenu Prime Video est affiché dans une WebContentsView de la fenêtre.
// Le module Widevine vient de la distribution castlabs (ECS) et est installé
// au premier démarrage via l'API `components`.

const path = require('node:path');
const { openCatalog } = require('./catalog');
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
const WIDEVINE_INSTALL_TIMEOUT_MS = 90_000;

const PARTITION = 'persist:prime';

let win = null;
let catalogWindow = null;
let site = null;
let ses = null;
let panel = null;
let siteAttached = false;
let saveTimer = null;
let drmProbe = null;
let drmSkipped = false;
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
    diagnostics: {
      cdm: cdmDetails(),
      logPath: path.join(dataDir, 'logs', 'desktop.log'),
    },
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

  panel = { name: 'splash', extra: {} };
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
              panel: panel ? panel.name : null,
              drm: drm.state,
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
    if (site && !site.webContents.isDestroyed()) site.webContents.close();
    site = null;
    siteAttached = false;
    htmlFullscreen = false;
    drmSkipped = false;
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

function cdmDetails() {
  const details = {
    dir: path.join(dataDir, 'WidevineCdm'),
    dirExists: false,
    versions: [],
    marker: null,
    status: null,
    version: null,
  };

  try {
    details.dirExists = fs.existsSync(details.dir);
    if (details.dirExists) {
      details.versions = fs.readdirSync(details.dir).filter((name) => /^\d/.test(name));
    }
  } catch (error) {
    details.error = String(error && error.message ? error.message : error);
  }

  try {
    const markerPath = path.join(dataDir, 'latest-component-updated-widevine-cdm');
    if (fs.existsSync(markerPath)) {
      details.marker = fs.readFileSync(markerPath, 'utf8').trim();
    }
  } catch {}

  try {
    if (components && typeof components.status === 'function') {
      const all = components.status() || {};
      const entry = all[components.WIDEVINE_CDM_ID] || Object.values(all).find((item) => item && typeof item === 'object') || null;
      if (entry) {
        details.status = entry.status || null;
        details.version = entry.version || null;
      }
    }
  } catch (error) {
    details.error = String(error && error.message ? error.message : error);
  }

  return details;
}

async function probeComponentHost() {
  const results = [];
  for (const url of ['https://update.googleapis.com/service/update2', 'https://clients2.google.com/service/update2']) {
    const started = Date.now();
    try {
      const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
      results.push(`${new URL(url).hostname} : HTTP ${response.status} (${Date.now() - started} ms)`);
    } catch (error) {
      results.push(`${new URL(url).hostname} : injoignable (${error.name || error.message})`);
    }
  }
  return results.join(' · ');
}

function restartApp() {
  log('INFO', 'Redémarrage de l’application demandé');
  app.relaunch();
  app.exit(0);
}

function skipDrmInstall() {
  drmSkipped = true;
  if (drm.state !== 'ready') {
    drm.state = 'skipped';
  }
  log('WARN', 'Installation Widevine ignorée');
  sendStatus();
  startSite();
}

function onWidevineReady(origin) {
  drm.state = 'ready';
  drm.message = '';
  drm.status = cdmDetails();
  log('INFO', `Widevine prêt (${origin}) : ${JSON.stringify(drm.status)}`);
  sendStatus();

  if (drmSkipped || site) {
    send('ui:toast', 'Module Widevine installé. Rechargez la page pour lire les vidéos.');
    return;
  }

  if (panel && panel.name === 'settings') {
    send('ui:toast', 'Module Widevine installé.');
    return;
  }

  if (panel && panel.name === 'drm') {
    hidePanel();
  }

  if (!site) {
    if (settings.firstRun) {
      showPanel('welcome');
    } else {
      startSite();
    }
  }
}

async function preparePlayback() {
  sendStatus();

  if (smokeOut) {
    // Test de démarrage : on simule un module prêt pour vérifier l’enchaînement
    // des écrans sans dépendre du réseau ni du téléchargement Widevine.
    settings.firstRun = true;
    drm.state = 'ready';
    sendStatus();
    onWidevineReady('test');
    return;
  }

  drm.state = 'installing';
  drm.message = '';
  sendStatus();
  log('INFO', 'Installation Widevine : début');

  const startedAt = Date.now();
  let outcome;

  try {
    if (!components || typeof components.whenReady !== 'function') {
      throw new Error('API components absente de ce runtime Electron.');
    }

    outcome = await Promise.race([
      components.whenReady().then(
        () => ({ ok: true }),
        (error) => ({ ok: false, error })
      ),
      new Promise((resolve) => {
        setTimeout(() => resolve({ timedOut: true }), WIDEVINE_INSTALL_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    outcome = { ok: false, error };
  }

  if (outcome.timedOut) {
    const host = await probeComponentHost();
    drm.state = 'timeout';
    drm.message = `Le module Widevine n’a pas répondu après ${Math.round(
      WIDEVINE_INSTALL_TIMEOUT_MS / 1000
    )} secondes.`;
    log('ERROR', `Installation Widevine : délai dépassé après ${Date.now() - startedAt} ms. ${host}`);

    if (!components || typeof components.whenReady !== 'function') {
      return;
    }

    components.whenReady().then(
      () => onWidevineReady('tardive'),
      () => {}
    );

    if (drmSkipped || site) {
      sendStatus();
      send('ui:toast', 'Module Widevine non installé : la lecture des vidéos reste indisponible.');
      return;
    }

    showPanel('drm', { message: drm.message, host, reason: 'timeout' });
    return;
  }

  if (!outcome.ok) {
    const error = outcome.error;
    const details =
      error && Array.isArray(error.errors) && error.errors.length > 0
        ? ` (${error.errors.map((item) => item.message || item.status || JSON.stringify(item)).join('; ')})`
        : '';
    drm.state = 'error';
    drm.message = `${error && error.message ? error.message : error}${details}`;
    log('ERROR', `Installation Widevine impossible : ${drm.message}`);

    if (drmSkipped) {
      sendStatus();
      return;
    }

    const host = await probeComponentHost();
    showPanel('drm', { message: drm.message, host, reason: 'error' });
    return;
  }

  log('INFO', `Installation Widevine terminée en ${Date.now() - startedAt} ms`);
  onWidevineReady('démarrage');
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
  ipcMain.on('app:continue-anyway', () => {
    drmSkipped = true;
    startSite();
  });
  ipcMain.on('app:skip-drm', () => skipDrmInstall());
  ipcMain.on('app:restart', () => restartApp());
  ipcMain.on('app:open-logs', () => {
    shell.openPath(path.join(dataDir, 'logs')).catch(() => {});
  });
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
      return;
    }

    if (drm.state === 'installing') {
      showPanel('splash');
      return;
    }

    if (drm.state === 'ready') {
      if (settings.firstRun) {
        showPanel('welcome');
      } else {
        startSite();
      }
      return;
    }

    if (drm.state === 'timeout' || drm.state === 'error') {
      showPanel('drm', { message: drm.message, reason: drm.state });
      return;
    }

    if (settings.firstRun) {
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
    const active = catalogWindow && !catalogWindow.isDestroyed() ? catalogWindow : win;
    if (active) {
      if (active.isMinimized()) {
        active.restore();
      }
      active.show();
      active.focus();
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

    log('INFO', `Démarrage version ${app.getVersion()} · données ${dataDir}`);
    log('INFO', `CDM initial : ${JSON.stringify(cdmDetails())}`);

    Menu.setApplicationMenu(null);
    createSession();
    registerIpc();
    const openPrime = () => {
      if (win && !win.isDestroyed()) { win.show(); win.focus(); return; }
      createWindow();
      if (settings.alwaysOnTop) win.setAlwaysOnTop(true);
      preparePlayback();
    };
    catalogWindow = openCatalog({ openPrime, smokeOut });
  });

  app.on('before-quit', () => {
    clearTimeout(saveTimer);
    saveWindowState();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
