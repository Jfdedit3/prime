'use strict';

// YTM Desktop — client YouTube Music non officiel.
// L'interface est entièrement maison. La lecture utilise le lecteur YouTube
// Music officiel dans une fenêtre cachée (aucun téléchargement, aucune pub
// supprimée, aucune protection contournée).

const path = require('node:path');
const fs = require('node:fs');
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  ipcMain,
  shell,
  screen,
  nativeTheme,
  globalShortcut,
  session,
} = require('electron');

const APP_NAME = 'YTM Desktop';
const APP_ID = 'io.github.jfdedit3.ytm';
const YTM_URL = 'https://music.youtube.com/';
const API_ROOT = 'https://www.googleapis.com/youtube/v3';
const PARTITION = 'persist:ytm';
const MAX_HISTORY = 100;
const POPULAR_TTL = 30 * 60 * 1000;
const SMOKE_TIMEOUT = 20_000;

let win = null;
let player = null;
let ses = null;
let tray = null;
let quitting = false;
let uiReady = false;
let playerReady = false;
let pollTimer = null;
let pollBusy = false;
let endHandled = false;
let mismatchHandled = false;
let mismatchGuardUntil = 0;
let dataDir = '';
let settingsPath = '';
let libraryPath = '';
let windowStatePath = '';
let saveTimer = null;
let volumeSaveTimer = null;
let smokeTimer = null;

const smokeOut = readArg('--smoke-out=');

let settings = {
  apiKey: '',
  accent: 'violet',
  volume: 0.8,
  alwaysOnTop: false,
};

let library = {
  favorites: [],
  history: [],
};

let windowState = {
  width: 1240,
  height: 820,
  x: null,
  y: null,
  maximized: false,
};

let playerState = {
  playing: false,
  time: 0,
  duration: 0,
  volume: 0.8,
  muted: false,
  title: '',
  artist: '',
  artwork: '',
  videoId: null,
};

let queue = [];
let queueIndex = -1;
let currentTrack = null;
let shuffle = false;
let repeat = 'off';
let popularCache = { at: 0, items: [] };
let lyricsCache = new Map();

function readArg(prefix) {
  const found = process.argv.find((value) => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

function log(level, message) {
  try {
    fs.mkdirSync(path.join(dataDir, 'logs'), { recursive: true });
    fs.appendFileSync(
      path.join(dataDir, 'logs', 'desktop.log'),
      `${new Date().toISOString()} [${level}] ${message}\n`
    );
  } catch {
    // Le journal ne doit jamais bloquer l'application.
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

function saveLibrary() {
  writeJson(libraryPath, library);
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

function scheduleSaveWindowState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveWindowState, 400);
}

function clampWindowState(state) {
  const displays = screen.getAllDisplays();
  const width = Math.min(Math.max(state.width || 1240, 980), 3840);
  const height = Math.min(Math.max(state.height || 820, 640), 2160);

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

function decodeHtml(value) {
  return String(value ?? '')
    .replace(/&#(\d+);/g, (_match, number) => String.fromCodePoint(Number(number)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, number) => String.fromCodePoint(parseInt(number, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function bestThumbnail(thumbnails) {
  if (!thumbnails) {
    return '';
  }
  const order = ['maxres', 'standard', 'high', 'medium', 'default'];
  for (const key of order) {
    if (thumbnails[key] && thumbnails[key].url) {
      return thumbnails[key].url;
    }
  }
  return '';
}

function parseIsoDuration(value) {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(value || ''));
  if (!match) {
    return 0;
  }
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
}

function normalizeTrack(track) {
  return {
    videoId: String(track && track.videoId ? track.videoId : ''),
    title: String(track && track.title ? track.title : 'Titre inconnu').slice(0, 300),
    artist: String(track && track.artist ? track.artist : 'Artiste inconnu').slice(0, 200),
    artwork: /^https:\/\//.test(String(track && track.artwork ? track.artwork : ''))
      ? String(track.artwork)
      : '',
    duration: Number(track && track.duration) || 0,
  };
}

function isValidTrack(track) {
  return track && typeof track.videoId === 'string' && /^[\w-]{11}$/.test(track.videoId);
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { Accept: 'application/json', ...(options.headers || {}) },
    signal: AbortSignal.timeout(12_000),
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message =
      payload && payload.error && payload.error.message
        ? payload.error.message
        : `Erreur réseau HTTP ${response.status}.`;
    const error = new Error(message);
    error.status = response.status;
    error.reason = payload && payload.error ? payload.error.status : '';
    throw error;
  }

  return payload;
}

function apiUrl(resource, params) {
  const search = new URLSearchParams({ ...params, key: settings.apiKey });
  return `${API_ROOT}/${resource}?${search.toString()}`;
}

async function searchMusic(query) {
  const text = String(query || '').trim();
  if (text.length < 2) {
    return { ok: true, items: [] };
  }
  if (!settings.apiKey) {
    return { ok: false, code: 'missing-key', message: 'Ajoute une clé API YouTube dans les paramètres.' };
  }

  try {
    const payload = await fetchJson(
      apiUrl('search', {
        part: 'snippet',
        type: 'video',
        videoCategoryId: '10',
        maxResults: '25',
        q: text,
      })
    );

    const items = (payload.items || [])
      .filter((item) => item.id && item.id.videoId)
      .map((item) =>
        normalizeTrack({
          videoId: item.id.videoId,
          title: decodeHtml(item.snippet.title),
          artist: decodeHtml(item.snippet.channelTitle),
          artwork: bestThumbnail(item.snippet.thumbnails),
        })
      );

    return { ok: true, items };
  } catch (error) {
    return apiError(error);
  }
}

function apiError(error) {
  if (error.status === 403) {
    return {
      ok: false,
      code: 'quota',
      message:
        'YouTube refuse la requête : clé invalide, API YouTube Data v3 désactivée, ou quota du jour dépassé.',
    };
  }
  if (error.status === 400) {
    return { ok: false, code: 'key', message: `Clé API refusée : ${error.message}` };
  }
  return { ok: false, code: 'network', message: error.message || 'Erreur réseau.' };
}

async function popularMusic() {
  if (Date.now() - popularCache.at < POPULAR_TTL && popularCache.items.length > 0) {
    return { ok: true, items: popularCache.items };
  }
  if (!settings.apiKey) {
    return { ok: false, code: 'missing-key', message: 'Ajoute une clé API YouTube dans les paramètres.' };
  }

  try {
    const payload = await fetchJson(
      apiUrl('videos', {
        part: 'snippet,contentDetails',
        chart: 'mostPopular',
        videoCategoryId: '10',
        maxResults: '12',
      })
    );

    const items = (payload.items || []).map((item) =>
      normalizeTrack({
        videoId: item.id,
        title: decodeHtml(item.snippet.title),
        artist: decodeHtml(item.snippet.channelTitle),
        artwork: bestThumbnail(item.snippet.thumbnails),
        duration: parseIsoDuration(item.contentDetails && item.contentDetails.duration),
      })
    );

    popularCache = { at: Date.now(), items };
    return { ok: true, items };
  } catch (error) {
    return apiError(error);
  }
}

async function getLyrics(trackInput) {
  const track = normalizeTrack(trackInput || {});
  const key = `${track.title}::${track.artist}`;

  if (lyricsCache.has(key)) {
    return lyricsCache.get(key);
  }

  if (!track.title || !track.artist) {
    return { ok: false, message: 'Titre inconnu.' };
  }

  try {
    const search = new URLSearchParams({
      track_name: track.title,
      artist_name: track.artist,
    });

    let payload = null;
    let response = await fetch(`https://lrclib.net/api/get?${search.toString()}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'YTMDesktop/3.0.0' },
      signal: AbortSignal.timeout(9_000),
    });

    if (response.ok) {
      payload = await response.json();
    } else {
      const query = new URLSearchParams({ q: `${track.title} ${track.artist}` });
      response = await fetch(`https://lrclib.net/api/search?${query.toString()}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'YTMDesktop/3.0.0' },
        signal: AbortSignal.timeout(9_000),
      });
      if (response.ok) {
        const results = await response.json();
        payload = Array.isArray(results) ? results.find((item) => item.syncedLyrics) || results[0] : null;
      }
    }

    if (!payload) {
      const missing = { ok: false, message: 'Aucune parole trouvée.' };
      lyricsCache.set(key, missing);
      return missing;
    }

    const result = {
      ok: true,
      synced: payload.syncedLyrics || '',
      plain: payload.plainLyrics || '',
    };
    lyricsCache.set(key, result);
    if (lyricsCache.size > 60) {
      lyricsCache.delete(lyricsCache.keys().next().value);
    }
    return result;
  } catch (error) {
    return { ok: false, message: 'Paroles indisponibles hors connexion.' };
  }
}

function currentPayload() {
  return {
    track: currentTrack,
    playing: Boolean(playerState.playing),
    time: Number(playerState.time) || 0,
    duration: Number(playerState.duration) || (currentTrack && currentTrack.duration) || 0,
    volume: Number(playerState.volume) || settings.volume,
    muted: Boolean(playerState.muted),
    shuffle,
    repeat,
    queue,
    index: queueIndex,
    ready: playerReady,
  };
}

function configPayload() {
  return {
    version: app.getVersion(),
    dataDir,
    hasKey: Boolean(settings.apiKey),
    accent: settings.accent,
    volume: settings.volume,
    favorites: library.favorites,
    history: library.history,
    alwaysOnTop: settings.alwaysOnTop,
    urls: {
      console: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
      music: YTM_URL,
    },
  };
}

function send(channel, payload) {
  if (win && !win.isDestroyed() && win.webContents) {
    win.webContents.send(channel, payload);
  }
}

function sendLibrary() {
  send('library:state', { favorites: library.favorites, history: library.history });
}

function sendPlayer() {
  send('player:state', currentPayload());
}

function normalizeLibrary() {
  const favorites = Array.isArray(library.favorites) ? library.favorites.filter(isValidTrack) : [];
  const history = Array.isArray(library.history) ? library.history.filter(isValidTrack) : [];

  library = {
    favorites: favorites.map(normalizeTrack).slice(0, 300),
    history: history.map(normalizeTrack).slice(0, MAX_HISTORY),
  };
}

function addHistory(track) {
  const clean = normalizeTrack(track);
  library.history = [clean, ...library.history.filter((item) => item.videoId !== clean.videoId)].slice(
    0,
    MAX_HISTORY
  );
  saveLibrary();
  sendLibrary();
}

function toggleFavorite(trackInput) {
  const track = normalizeTrack(trackInput);
  if (!track.videoId) {
    return { ok: false };
  }

  const exists = library.favorites.some((item) => item.videoId === track.videoId);
  if (exists) {
    library.favorites = library.favorites.filter((item) => item.videoId !== track.videoId);
  } else {
    library.favorites = [track, ...library.favorites].slice(0, 300);
  }

  saveLibrary();
  sendLibrary();
  return { ok: true, favorite: !exists };
}

function createPlayer() {
  player = new BrowserWindow({
    width: 1120,
    height: 760,
    show: false,
    focusable: true,
    title: 'YouTube Music',
    backgroundColor: '#030303',
    autoHideMenuBar: true,
    webPreferences: {
      partition: PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  player.webContents.setUserAgent(
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${
      process.versions.chrome || '142.0.0.0'
    } Safari/537.36`
  );

  const loadHome = () => {
    player.loadURL(YTM_URL).catch((error) => log('WARN', `Chargement YTM impossible : ${error.message}`));
  };

  player.webContents.on('did-finish-load', () => {
    playerReady = true;
    sendPlayer();
    setTimeout(() => {
      playerExec(
        `(() => { const v = document.querySelector('video'); if (v) { v.volume = ${Number(settings.volume) || 0.8}; } })()`
      ).catch(() => {});
      forcePlay().catch(() => {});
    }, 1200);
  });

  player.webContents.on('did-fail-load', (_event, code, description) => {
    log('WARN', `Échec YTM ${code} ${description}`);
    playerReady = false;
    sendPlayer();
  });

  player.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https:\/\/)([a-z0-9-]+\.)?(youtube\.com|google\.com)\//i.test(url)) {
      player.loadURL(url).catch(() => {});
    } else if (/^https:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  player.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      player.hide();
    }
  });

  player.on('closed', () => {
    player = null;
    playerReady = false;
  });

  loadHome();
}

function playerExec(code) {
  if (!player || player.isDestroyed()) {
    return Promise.reject(new Error('Lecteur indisponible.'));
  }
  return player.webContents.executeJavaScript(code, true);
}

function readPlayerState() {
  return playerExec(`(() => {
    const video = document.querySelector('video');
    const media = navigator.mediaSession && navigator.mediaSession.metadata;
    const artwork = media && media.artwork && media.artwork.length
      ? media.artwork[media.artwork.length - 1].src
      : '';
    return {
      playing: video ? !video.paused && !video.ended : false,
      time: video ? Number(video.currentTime) || 0 : 0,
      duration: video ? Number(video.duration) || 0 : 0,
      volume: video ? Number(video.volume) : 0.8,
      muted: video ? Boolean(video.muted) : false,
      title: media ? media.title || '' : '',
      artist: media ? media.artist || '' : '',
      artwork,
      videoId: new URL(location.href).searchParams.get('v') || null,
    };
  })()`);
}

function forcePlay() {
  return playerExec(`(() => {
    const video = document.querySelector('video');
    if (!video) return false;
    if (video.paused) { video.play().catch(() => {}); }
    return true;
  })()`);
}

async function pollPlayer() {
  if (!player || player.isDestroyed() || !playerReady || pollBusy) {
    return;
  }

  pollBusy = true;
  try {
    const next = await readPlayerState();
    const wasPlaying = playerState.playing;
    playerState = { ...playerState, ...next };

    // YouTube Music peut enchaîner une recommandation après un titre. Si l'URL
    // ne correspond plus au titre de notre file, on reprend la main.
    let takenOver = false;
    if (currentTrack && next.videoId && Date.now() >= mismatchGuardUntil) {
      if (next.videoId === currentTrack.videoId) {
        mismatchHandled = false;
      } else if (!mismatchHandled) {
        mismatchHandled = true;
        takenOver = true;
        log('INFO', `Lecture hors file (${next.videoId}) — reprise de la file.`);
        if (repeat === 'one') {
          playTrack(currentTrack);
        } else {
          handleTrackEnd();
        }
      }
    }

    if (!takenOver) {
      if (next.playing) {
        endHandled = false;
      } else if (
        wasPlaying &&
        !endHandled &&
        next.duration > 0 &&
        next.time >= next.duration - 0.6
      ) {
        endHandled = true;
        handleTrackEnd();
      }
    }

    sendPlayer();
  } catch {
    // La page peut être en cours de navigation.
  } finally {
    pollBusy = false;
  }
}

function handleTrackEnd() {
  if (repeat === 'one') {
    playerExec(`(() => { const v = document.querySelector('video'); if (v) { v.currentTime = 0; v.play().catch(() => {}); } })()`).catch(
      () => {}
    );
    return;
  }

  if (repeat === 'all' && queue.length > 0) {
    goNext(true);
    return;
  }

  if (queueIndex >= 0 && queueIndex < queue.length - 1) {
    goNext();
    return;
  }

  // Fin de la file : on arrête le lecteur au lieu de laisser YouTube Music
  // enchaîner une recommandation hors de l'interface.
  playerExec(`(() => { const v = document.querySelector('video'); if (v) v.pause(); })()`).catch(
    () => {}
  );
}

function playTrack(trackInput, list) {
  const track = normalizeTrack(trackInput);
  if (!track.videoId) {
    return { ok: false, message: 'Titre invalide.' };
  }

  if (Array.isArray(list) && list.length > 0) {
    queue = list.map(normalizeTrack).filter((item) => item.videoId);
    queueIndex = queue.findIndex((item) => item.videoId === track.videoId);
    if (queueIndex < 0) {
      queue.unshift(track);
      queueIndex = 0;
    }
  } else if (!queue.some((item) => item.videoId === track.videoId)) {
    queue = [...queue, track];
    queueIndex = queue.length - 1;
  } else {
    queueIndex = queue.findIndex((item) => item.videoId === track.videoId);
  }

  currentTrack = track;
  addHistory(track);
  endHandled = true;
  mismatchHandled = false;
  mismatchGuardUntil = Date.now() + 3000;
  sendPlayer();

  if (!player || player.isDestroyed()) {
    createPlayer();
  }

  playerReady = false;
  player
    .loadURL(`${YTM_URL}watch?v=${encodeURIComponent(track.videoId)}`)
    .then(() => {
      setTimeout(() => forcePlay().catch(() => {}), 900);
      setTimeout(() => forcePlay().catch(() => {}), 2500);
    })
    .catch((error) => log('WARN', `Lecture impossible : ${error.message}`));

  return { ok: true };
}

function goNext(auto = false) {
  if (queue.length === 0) {
    playerExec('document.querySelector(".next-button")?.click()').catch(() => {});
    return { ok: true };
  }

  if (repeat === 'one' && auto) {
    handleTrackEnd();
    return { ok: true };
  }

  const nextIndex = queueIndex >= 0 ? (queueIndex + 1) % queue.length : 0;
  return playTrack(queue[nextIndex]);
}

function goPrev() {
  if (playerState.time > 4) {
    playerExec(`(() => { const v = document.querySelector('video'); if (v) v.currentTime = 0; })()`).catch(
      () => {}
    );
    return { ok: true };
  }

  if (queue.length === 0) {
    playerExec('document.querySelector(".previous-button")?.click()').catch(() => {});
    return { ok: true };
  }

  const prevIndex = queueIndex > 0 ? queueIndex - 1 : queue.length - 1;
  return playTrack(queue[prevIndex]);
}

function togglePlay() {
  if (!player || player.isDestroyed()) {
    createPlayer();
    return { ok: true };
  }

  playerExec(`(() => {
    const video = document.querySelector('video');
    if (!video) return false;
    if (video.paused) { video.play().catch(() => {}); } else { video.pause(); }
    return true;
  })()`).catch(() => {});

  return { ok: true };
}

function seekTo(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  playerExec(`(() => { const v = document.querySelector('video'); if (v) v.currentTime = ${value}; })()`).catch(
    () => {}
  );
  return { ok: true };
}

function setVolume(value) {
  const volume = Math.min(1, Math.max(0, Number(value) || 0));
  settings.volume = volume;
  clearTimeout(volumeSaveTimer);
  volumeSaveTimer = setTimeout(saveSettings, 400);
  playerExec(
    `(() => { const v = document.querySelector('video'); if (v) { v.volume = ${volume}; v.muted = false; } })()`
  ).catch(() => {});
  playerState.volume = volume;
  playerState.muted = false;
  sendPlayer();
  return { ok: true, volume };
}

function toggleMute() {
  playerExec(`(() => { const v = document.querySelector('video'); if (v) v.muted = !v.muted; })()`).catch(
    () => {}
  );
  return { ok: true };
}

function toggleShuffle() {
  shuffle = !shuffle;
  if (shuffle && queue.length > 1) {
    const current = queue[queueIndex];
    const rest = queue.filter((item) => item.videoId !== (current && current.videoId));
    for (let index = rest.length - 1; index > 0; index -= 1) {
      const random = Math.floor(Math.random() * (index + 1));
      [rest[index], rest[random]] = [rest[random], rest[index]];
    }
    queue = current ? [current, ...rest] : rest;
    queueIndex = current ? 0 : -1;
  }
  sendPlayer();
  return { ok: true, shuffle };
}

function cycleRepeat() {
  repeat = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
  sendPlayer();
  return { ok: true, repeat };
}

function showWindow() {
  if (!win) {
    return;
  }
  if (win.isMinimized()) {
    win.restore();
  }
  win.show();
  win.focus();
}

function createWindow() {
  const state = clampWindowState(windowState);

  win = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 980,
    minHeight: 640,
    frame: false,
    show: false,
    backgroundColor: '#07080d',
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
    sendWindowState();
  });

  win.webContents.on('did-finish-load', () => {
    send('app:config', configPayload());
    sendPlayer();
    sendWindowState();
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') {
      return;
    }
    if (input.key === 'F11') {
      setFullscreen(!win.isFullScreen());
      event.preventDefault();
    } else if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
      win.webContents.reload();
      event.preventDefault();
    } else if (input.key === 'F12') {
      toggleDevTools();
      event.preventDefault();
    }
  });

  win.on('resize', () => {
    sendWindowState();
    scheduleSaveWindowState();
  });
  win.on('move', () => scheduleSaveWindowState());
  win.on('maximize', () => {
    sendWindowState();
    scheduleSaveWindowState();
  });
  win.on('unmaximize', () => {
    sendWindowState();
    scheduleSaveWindowState();
  });
  win.on('enter-full-screen', () => sendWindowState());
  win.on('leave-full-screen', () => sendWindowState());
  win.on('close', () => saveWindowState());
  win.on('closed', () => {
    win = null;
    if (!quitting) {
      app.quit();
    }
  });

  if (settings.alwaysOnTop) {
    win.setAlwaysOnTop(true);
  }

  win.setMenuBarVisibility(false);
}

function sendWindowState() {
  if (!win) {
    return;
  }
  send('window:state', { maximized: win.isMaximized(), fullscreen: win.isFullScreen() });
}

function setFullscreen(value) {
  if (!win) {
    return;
  }
  win.setFullScreen(value);
  sendWindowState();
}

function toggleDevTools() {
  if (!win) {
    return;
  }
  if (win.webContents.isDevToolsOpened()) {
    win.webContents.closeDevTools();
  } else {
    win.webContents.openDevTools({ mode: 'detach' });
  }
}

function openExternalUrl(url) {
  const allowed = ['console.cloud.google.com', 'developers.google.com', 'music.youtube.com', 'lrclib.net', 'github.com'];
  try {
    const parsed = new URL(String(url));
    if (parsed.protocol !== 'https:' || !allowed.some((host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`))) {
      return { ok: false, message: 'Lien non autorisé.' };
    }
  } catch {
    return { ok: false, message: 'Lien invalide.' };
  }

  shell.openExternal(String(url)).catch(() => {});
  return { ok: true };
}

function createTray() {
  try {
    tray = new Tray(path.join(__dirname, '..', '..', 'build', 'icon.ico'));
    tray.setToolTip(APP_NAME);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Afficher YTM Desktop', click: showWindow },
        { type: 'separator' },
        { label: 'Lecture / pause', click: () => togglePlay() },
        { label: 'Suivant', click: () => goNext() },
        { label: 'Précédent', click: () => goPrev() },
        { type: 'separator' },
        {
          label: 'Quitter',
          click: () => {
            quitting = true;
            app.quit();
          },
        },
      ])
    );
    tray.on('click', showWindow);
  } catch (error) {
    log('WARN', `Tray indisponible : ${error.message}`);
  }
}

function registerMediaKeys() {
  try {
    globalShortcut.register('MediaPlayPause', () => togglePlay());
    globalShortcut.register('MediaNextTrack', () => goNext());
    globalShortcut.register('MediaPreviousTrack', () => goPrev());
  } catch {
    // Raccourcis média déjà pris par un autre logiciel.
  }
}

function writeSmokeMarker(payload) {
  if (!smokeOut) {
    return;
  }
  try {
    fs.writeFileSync(smokeOut, JSON.stringify(payload));
  } catch (error) {
    log('ERROR', `Marqueur de test impossible : ${error.message}`);
  }
}

function registerIpc() {
  ipcMain.on('ui:ready', () => {
    uiReady = true;
    clearTimeout(smokeTimer);
    if (smokeOut) {
      // La fenêtre peut finir son premier rendu juste après l'IPC : on laisse
      // un court délai pour que le test vérifie une fenêtre réellement visible.
      setTimeout(() => {
        writeSmokeMarker({
          ok: true,
          version: app.getVersion(),
          visible: Boolean(win && win.isVisible()),
          uiReady: true,
          hasKey: Boolean(settings.apiKey),
        });
        setTimeout(() => app.exit(0), 800);
      }, 1200);
    }
  });

  ipcMain.on('ui:error', (_event, message) => {
    log('ERROR', `Interface : ${String(message).slice(0, 500)}`);
  });

  ipcMain.on('window:minimize', () => win?.minimize());
  ipcMain.on('window:toggle-maximize', () => {
    if (!win || win.isFullScreen()) {
      return;
    }
    win.isMaximized() ? win.unmaximize() : win.maximize();
    sendWindowState();
  });
  ipcMain.on('window:close', () => win?.close());
  ipcMain.on('app:devtools', () => toggleDevTools());
  ipcMain.on('app:open-folder', () => shell.openPath(dataDir).catch(() => {}));
  ipcMain.on('app:open-external', (_event, url) => openExternalUrl(url));
  ipcMain.on('app:login', () => {
    if (player && !player.isDestroyed()) {
      player.show();
      player.focus();
    }
  });
  ipcMain.on('app:set-topmost', (_event, value) => {
    settings.alwaysOnTop = Boolean(value);
    saveSettings();
    win?.setAlwaysOnTop(settings.alwaysOnTop);
  });

  ipcMain.handle('app:config', () => configPayload());
  ipcMain.handle('app:set-accent', (_event, accent) => {
    const allowed = ['violet', 'cyan', 'emerald', 'rose', 'amber'];
    settings.accent = allowed.includes(accent) ? accent : 'violet';
    saveSettings();
    return { ok: true, accent: settings.accent };
  });
  ipcMain.handle('app:set-key', async (_event, key) => {
    const value = String(key || '').trim();
    settings.apiKey = value;
    popularCache = { at: 0, items: [] };
    saveSettings();

    if (!value) {
      return { ok: true, hasKey: false };
    }

    try {
      await fetchJson(
        apiUrl('videos', { part: 'snippet', chart: 'mostPopular', videoCategoryId: '10', maxResults: '1' })
      );
      return { ok: true, hasKey: true };
    } catch (error) {
      return { ok: false, hasKey: true, message: apiError(error).message };
    }
  });

  ipcMain.handle('music:search', (_event, query) => searchMusic(query));
  ipcMain.handle('music:popular', () => popularMusic());
  ipcMain.handle('lyrics:get', (_event, track) => getLyrics(track));

  ipcMain.handle('player:play', (_event, track, list) => playTrack(track, list));
  ipcMain.handle('player:toggle', () => togglePlay());
  ipcMain.handle('player:next', () => goNext());
  ipcMain.handle('player:prev', () => goPrev());
  ipcMain.handle('player:seek', (_event, seconds) => seekTo(seconds));
  ipcMain.handle('player:volume', (_event, value) => setVolume(value));
  ipcMain.handle('player:mute', () => toggleMute());
  ipcMain.handle('player:shuffle', () => toggleShuffle());
  ipcMain.handle('player:repeat', () => cycleRepeat());

  ipcMain.handle('library:toggle-favorite', (_event, track) => toggleFavorite(track));
  ipcMain.handle('library:clear-history', () => {
    library.history = [];
    saveLibrary();
    sendLibrary();
    return { ok: true };
  });
}

app.setName(APP_NAME);
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);

  app.whenReady().then(() => {
    nativeTheme.themeSource = 'dark';
    Menu.setApplicationMenu(null);

    dataDir = app.getPath('userData');
    settingsPath = path.join(dataDir, 'settings.json');
    libraryPath = path.join(dataDir, 'library.json');
    windowStatePath = path.join(dataDir, 'window-state.json');

    settings = { ...settings, ...readJson(settingsPath, {}) };
    library = { ...library, ...readJson(libraryPath, {}) };
    windowState = { ...windowState, ...readJson(windowStatePath, {}) };
    normalizeLibrary();

    ses = session.fromPartition(PARTITION, { cache: true });
    ses.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);

    log('INFO', `Démarrage ${app.getVersion()} · clé API : ${settings.apiKey ? 'oui' : 'non'}`);

    registerIpc();
    createWindow();
    createTray();
    registerMediaKeys();

    if (!smokeOut) {
      createPlayer();
      pollTimer = setInterval(pollPlayer, 700);
    } else {
      smokeTimer = setTimeout(() => {
        writeSmokeMarker({ ok: false, reason: 'ui-timeout' });
        app.exit(1);
      }, SMOKE_TIMEOUT);
    }
  });

  app.on('before-quit', () => {
    quitting = true;
    clearTimeout(saveTimer);
    clearInterval(pollTimer);
    clearTimeout(smokeTimer);
    clearTimeout(volumeSaveTimer);
    saveSettings();
    globalShortcut.unregisterAll();
    saveWindowState();
  });

  app.on('window-all-closed', () => app.quit());
}
