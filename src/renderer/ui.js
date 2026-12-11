'use strict';

/* YTM studio — logique de l'interface. */

const $ = (id) => document.getElementById(id);

const PLACEHOLDER =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1c2030"/><stop offset="1" stop-color="#0b0d14"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><g fill="none" stroke="#5a6178" stroke-width="7" stroke-linecap="round"><path d="M120 190V95l80-16v90"/><circle cx="105" cy="192" r="17"/><circle cx="185" cy="171" r="17"/></g></svg>'
  );

const state = {
  config: null,
  view: 'home',
  libraryTab: 'favorites',
  hasKey: false,
  favorites: [],
  history: [],
  popular: [],
  popularLoading: false,
  search: { query: '', items: [], loading: false, error: '', searched: false },
  player: {
    track: null,
    playing: false,
    time: 0,
    duration: 0,
    volume: 0.8,
    muted: false,
    shuffle: false,
    repeat: 'off',
    queue: [],
    index: -1,
    ready: false,
  },
  lyrics: { trackKey: '', loading: false, synced: [], plain: '', message: '', current: -1 },
  queueOpen: false,
  nowPlaying: false,
  lyricsVisible: false,
  seeking: false,
  lastPlayerAt: 0,
  displayTime: 0,
  queueSignature: '',
  favoriteIds: new Set(),
};

let toastTimer = null;

/* ---------------- Utilitaires ---------------- */

function formatTime(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(value / 60);
  const rest = value % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

function trackKey(track) {
  if (!track) return '';
  return track.videoId || `${track.title}|${track.artist}`;
}

function currentTrack() {
  return state.player.track;
}

function isFavorite(track) {
  return Boolean(track && state.favoriteIds.has(track.videoId));
}

function showToast(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
}

function paintRange(input) {
  if (!input) return;
  const min = Number(input.min) || 0;
  const max = Number(input.max) || 100;
  const value = Number(input.value) || 0;
  const percent = max > min ? ((value - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--fill', `${Math.min(100, Math.max(0, percent))}%`);
}

function applyAccent(accent) {
  document.body.dataset.accent = accent || 'violet';
  document.querySelectorAll('.swatch').forEach((swatch) => {
    swatch.classList.toggle('active', swatch.dataset.accent === document.body.dataset.accent);
  });
}

function openModal(id) {
  const modal = $(id);
  if (!modal) return;
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeModal(id) {
  const modal = $(id);
  if (!modal) return;
  modal.hidden = true;
  if (!document.querySelector('.modal:not([hidden])')) {
    document.body.style.overflow = '';
  }
}

function setView(view) {
  state.view = view;
  ['home', 'search', 'library'].forEach((name) => {
    $('view-' + name).hidden = name !== view;
  });
  document.querySelectorAll('.nav-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.view === view);
  });
  if (view === 'home') renderHome();
  if (view === 'search') {
    if (!state.search.searched && !state.search.loading) {
      renderSearch();
    }
    $('search-input').focus();
  }
  if (view === 'library') renderLibrary();
  document.querySelector('.content').scrollTop = 0;
}

/* ---------------- Rendu ---------------- */

function makeRow(track, list, options = {}) {
  const template = $('row-template');
  const row = template.content.firstElementChild.cloneNode(true);
  const image = row.querySelector('.row-art img');
  image.src = track.artwork || PLACEHOLDER;
  image.addEventListener('error', () => {
    image.src = PLACEHOLDER;
  });
  row.querySelector('.row-title').textContent = track.title || 'Titre inconnu';
  row.querySelector('.row-artist').textContent = track.artist || 'Artiste inconnu';
  row.querySelector('.row-duration').textContent = track.duration ? formatTime(track.duration) : '';
  row.dataset.videoId = track.videoId || '';

  const current = currentTrack();
  if (current && track.videoId && current.videoId === track.videoId) {
    row.classList.add('playing');
  }

  const favoriteButton = row.querySelector('[data-action="favorite"]');
  if (isFavorite(track)) {
    favoriteButton.classList.add('active');
  }

  row.addEventListener('click', (event) => {
    if (event.target.closest('button')) return;
    playTrack(track, list);
  });

  favoriteButton.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleFavorite(track);
  });

  row.querySelector('[data-action="play"]').addEventListener('click', (event) => {
    event.stopPropagation();
    playTrack(track, list);
  });

  if (options.compact) {
    row.classList.add('compact');
  }

  return row;
}

function makeCard(track, list) {
  const template = $('card-template');
  const card = template.content.firstElementChild.cloneNode(true);
  const image = card.querySelector('img');
  image.src = track.artwork || PLACEHOLDER;
  image.addEventListener('error', () => {
    image.src = PLACEHOLDER;
  });
  card.querySelector('.card-title').textContent = track.title || 'Titre inconnu';
  card.querySelector('.card-artist').textContent = track.artist || 'Artiste inconnu';

  const playButton = card.querySelector('[data-action="play"]');
  playButton.addEventListener('click', (event) => {
    event.stopPropagation();
    playTrack(track, list);
  });
  card.addEventListener('click', () => playTrack(track, list));

  return card;
}

function renderHome() {
  $('count-fav').textContent = String(state.favorites.length);
  $('key-banner').hidden = state.hasKey;
  $('key-indicator').textContent = state.hasKey ? 'API prête' : 'Sans clé API';
  $('key-indicator').classList.toggle('ok', state.hasKey);

  const hour = new Date().getHours();
  $('greeting').textContent = hour < 6 ? 'Bonne nuit' : hour < 12 ? 'Bonjour' : hour < 18 ? 'Bon après-midi' : 'Bonsoir';
  $('home-sub').textContent = state.hasKey
    ? 'Ta musique, dans une interface qui t’appartient.'
    : 'Ajoute une clé API pour chercher des titres.';

  $('popular-skeleton').hidden = !state.popularLoading;
  $('popular-cards').hidden = state.popularLoading;
  $('popular-cards').textContent = '';

  if (state.popular.length > 0) {
    const list = state.popular;
    state.popular.slice(0, 10).forEach((track) => {
      $('popular-cards').appendChild(makeCard(track, list));
    });

    const featured = state.popular[0];
    $('hero').hidden = false;
    $('hero-title').textContent = featured.title;
    $('hero-artist').textContent = featured.artist;
    $('hero-art').src = featured.artwork || PLACEHOLDER;
    $('hero-art').onerror = () => {
      $('hero-art').src = PLACEHOLDER;
    };
    $('hero-play').onclick = () => playTrack(featured, state.popular);
    $('hero-fav').onclick = () => toggleFavorite(featured);
    $('hero-fav').textContent = isFavorite(featured) ? 'Retirer le favori' : 'Favori';
  } else {
    $('hero').hidden = true;
  }

  $('home-history').textContent = '';
  state.history.slice(0, 6).forEach((track) => {
    $('home-history').appendChild(makeRow(track, state.history));
  });
  $('home-history-empty').hidden = state.history.length > 0;

  $('home-favorites').textContent = '';
  state.favorites.slice(0, 6).forEach((track) => {
    $('home-favorites').appendChild(makeRow(track, state.favorites));
  });
  $('home-favorites-empty').hidden = state.favorites.length > 0;
}

function renderSearch() {
  const empty = $('search-empty');
  const results = $('search-results');
  const status = $('search-status');
  results.textContent = '';

  if (state.search.loading) {
    status.textContent = 'Recherche en cours…';
    empty.hidden = true;
    return;
  }

  if (state.search.error) {
    status.textContent = state.search.error;
  } else if (state.search.searched) {
    status.textContent =
      state.search.items.length > 0
        ? `${state.search.items.length} résultat${state.search.items.length > 1 ? 's' : ''} pour « ${state.search.query} »`
        : `Aucun résultat pour « ${state.search.query} ».`;
  } else {
    status.textContent = 'Cherche un artiste, un titre ou un album.';
  }

  state.search.items.forEach((track) => {
    results.appendChild(makeRow(track, state.search.items));
  });

  empty.hidden = state.search.loading || state.search.searched || state.search.items.length > 0;
}

function renderLibrary() {
  const items = state.libraryTab === 'favorites' ? state.favorites : state.history;
  $('library-sub').textContent = `${items.length} titre${items.length > 1 ? 's' : ''}`;
  $('library-rows').textContent = '';
  items.forEach((track) => {
    $('library-rows').appendChild(makeRow(track, items));
  });
  $('library-empty').hidden = items.length > 0;
  $('clear-history').hidden = state.libraryTab !== 'history' || items.length === 0;

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.tab === state.libraryTab);
  });
}

function renderQueue() {
  const signature = state.player.queue.map((item) => item.videoId).join('|') + '#' + state.player.index;
  if (signature === state.queueSignature) {
    $('queue-drawer').hidden = !state.queueOpen;
    return;
  }
  state.queueSignature = signature;

  const list = $('queue-list');
  list.textContent = '';
  state.player.queue.forEach((track, index) => {
    const row = makeRow(track, state.player.queue);
    if (index === state.player.index) {
      row.classList.add('playing');
    }
    list.appendChild(row);
  });
  $('queue-empty').hidden = state.player.queue.length > 0;
  $('queue-drawer').hidden = !state.queueOpen;
}

function updateFavoriteButton(button, active) {
  if (button) button.classList.toggle('active', Boolean(active));
}

function renderPlayer() {
  const player = state.player;
  const track = player.track;
  const title = track ? track.title : 'Rien en lecture';
  const artist = track ? track.artist : 'Choisis un titre';
  const artwork = (track && track.artwork) || PLACEHOLDER;
  const duration = player.duration || (track && track.duration) || 0;
  const time = state.seeking ? state.displayTime : player.time;

  document.body.classList.toggle('playing', Boolean(player.playing && track));

  [['pb-title', title], ['pb-artist', artist], ['np-title', title], ['np-artist', artist]].forEach(
    ([id, value]) => {
      $(id).textContent = value;
    }
  );

  ['pb-art', 'np-art'].forEach((id) => {
    const image = $(id);
    if (image.dataset.src !== artwork) {
      image.src = artwork;
      image.dataset.src = artwork;
      image.onerror = () => {
        image.src = PLACEHOLDER;
      };
    }
  });

  $('np-backdrop').style.backgroundImage = `url("${artwork.replace(/"/g, '\\"')}")`;

  $('pb-time').textContent = formatTime(time);
  $('pb-duration').textContent = formatTime(duration);
  $('np-time').textContent = formatTime(time);
  $('np-duration').textContent = formatTime(duration);

  const ratio = duration > 0 ? Math.min(1000, (time / duration) * 1000) : 0;
  if (!state.seeking && document.activeElement !== $('pb-seek')) {
    $('pb-seek').value = String(ratio);
  }
  if (!state.seeking && document.activeElement !== $('np-seek')) {
    $('np-seek').value = String(ratio);
  }
  paintRange($('pb-seek'));
  paintRange($('np-seek'));

  if (document.activeElement !== $('pb-volume')) {
    $('pb-volume').value = String(Math.round((player.volume ?? 0.8) * 100));
  }
  paintRange($('pb-volume'));

  $('pb-shuffle').classList.toggle('active', player.shuffle);
  $('np-shuffle').classList.toggle('active', player.shuffle);
  $('pb-repeat').classList.toggle('active', player.repeat !== 'off');
  $('np-repeat').classList.toggle('active', player.repeat !== 'off');
  $('pb-repeat').title =
    player.repeat === 'one' ? 'Répéter : titre' : player.repeat === 'all' ? 'Répéter : tout' : 'Répéter : non';
  $('np-repeat').title = $('pb-repeat').title;

  updateFavoriteButton($('pb-fav'), isFavorite(track));
  updateFavoriteButton($('np-fav'), isFavorite(track));
  $('pb-fav').title = isFavorite(track) ? 'Retirer des favoris' : 'Ajouter aux favoris';
  $('np-fav').textContent = isFavorite(track) ? 'Retirer le favori' : 'Favori';

  $('np-lyrics-toggle').classList.toggle('active', state.lyricsVisible);

  renderQueue();
  renderLyricsHighlight();
}

function renderLyrics() {
  const container = $('lyrics-lines');
  const status = $('lyrics-status');
  container.textContent = '';
  state.lyrics.current = -1;

  if (state.lyrics.loading) {
    status.textContent = 'Recherche…';
    container.innerHTML = '<p class="plain">Chargement des paroles…</p>';
    return;
  }

  if (state.lyrics.synced.length > 0) {
    status.textContent = 'Synchronisées';
    state.lyrics.synced.forEach((line, index) => {
      const element = document.createElement('p');
      element.className = 'lyric-line';
      element.dataset.index = String(index);
      element.textContent = line.text;
      container.appendChild(element);
    });
    return;
  }

  if (state.lyrics.plain) {
    status.textContent = 'Texte';
    const element = document.createElement('p');
    element.className = 'plain';
    element.textContent = state.lyrics.plain;
    container.appendChild(element);
    return;
  }

  status.textContent = '';
  container.innerHTML = '<p class="plain">Aucune parole disponible pour ce titre.</p>';
}

function renderLyricsHighlight() {
  if (!state.lyricsVisible || state.lyrics.synced.length === 0) return;
  const time = state.seeking ? state.displayTime : state.player.time;
  let index = -1;
  for (let cursor = 0; cursor < state.lyrics.synced.length; cursor += 1) {
    if (state.lyrics.synced[cursor].time <= time + 0.15) index = cursor;
    else break;
  }
  if (index === state.lyrics.current) return;
  state.lyrics.current = index;
  const lines = document.querySelectorAll('.lyric-line');
  lines.forEach((line, cursor) => line.classList.toggle('current', cursor === index));
  const current = lines[index];
  if (current) {
    current.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

function renderAll() {
  state.favoriteIds = new Set(state.favorites.map((track) => track.videoId).filter(Boolean));
  renderHome();
  renderSearch();
  renderLibrary();
  renderPlayer();
}

/* ---------------- Données ---------------- */

function applyConfig(config) {
  if (!config) return;
  state.config = config;
  state.hasKey = Boolean(config.hasKey);
  state.favorites = Array.isArray(config.favorites) ? config.favorites : [];
  state.history = Array.isArray(config.history) ? config.history : [];
  state.favoriteIds = new Set(state.favorites.map((track) => track.videoId).filter(Boolean));
  if (typeof config.volume === 'number' && !state.player.track) {
    state.player.volume = config.volume;
  }
  applyAccent(config.accent || 'violet');
  $('app-version').textContent = config.version || '–';
  $('settings-version').textContent = config.version || '–';
  $('settings-topmost').checked = Boolean(config.alwaysOnTop);
  renderAll();
}

async function loadPopular(force = false) {
  if (!state.hasKey || state.popularLoading) {
    renderHome();
    return;
  }
  if (state.popular.length > 0 && !force) {
    renderHome();
    return;
  }

  state.popularLoading = true;
  renderHome();
  try {
    const result = await window.api.popular();
    if (result.ok) {
      state.popular = result.items || [];
    } else {
      state.popular = [];
      if (result.code !== 'missing-key') {
        showToast(result.message || 'Impossible de charger les tendances.');
      }
    }
  } catch {
    state.popular = [];
    showToast('Impossible de joindre YouTube.');
  } finally {
    state.popularLoading = false;
    renderHome();
  }
}

async function doSearch(query, options = {}) {
  const text = String(query || '').trim();
  if (text.length < 2) {
    showToast('Tape au moins 2 caractères.');
    return;
  }

  setView('search');
  $('search-input').value = text;
  $('title-search').value = text;
  state.search = { query: text, items: [], loading: true, error: '', searched: false };
  renderSearch();

  try {
    const result = await window.api.search(text);
    if (state.search.query !== text) return;

    if (result.ok) {
      state.search.items = result.items || [];
      state.search.error = '';
    } else {
      state.search.items = [];
      state.search.error = result.message || 'Recherche impossible.';
      if (result.code === 'missing-key') {
        openSetup();
      } else {
        showToast(state.search.error);
      }
    }
  } catch {
    state.search.error = 'Impossible de joindre YouTube.';
    showToast(state.search.error);
  } finally {
    state.search.loading = false;
    state.search.searched = true;
    renderSearch();
  }

  if (options.focus) {
    $('search-input').focus();
  }
}

function playTrack(track, list) {
  if (!track) return;
  const context = Array.isArray(list) && list.length > 0 ? list : [track];
  state.player.track = track;
  state.player.queue = context;
  state.player.index = context.findIndex((item) => item.videoId === track.videoId);
  state.lastPlayerAt = performance.now();
  state.player.time = 0;
  state.player.duration = track.duration || 0;
  state.lyricsVisible = false;
  state.lyrics = { trackKey: '', loading: false, synced: [], plain: '', message: '', current: -1 };
  renderAll();
  renderLyrics();

  window.api.play(track, context).catch((error) => {
    showToast(`Lecture impossible : ${error.message}`);
  });
}

async function toggleFavorite(track) {
  if (!track) return;
  try {
    const result = await window.api.toggleFavorite(track);
    if (result.ok) {
      showToast(result.favorite ? 'Ajouté aux favoris' : 'Retiré des favoris');
    }
  } catch {
    showToast('Impossible de mettre à jour les favoris.');
  }
}

function login() {
  window.api.login();
  showToast('Connecte-toi dans la fenêtre YouTube Music, puis ferme-la.');
}

async function loadLyrics() {
  const track = currentTrack();
  if (!track) return;
  const key = trackKey(track);
  if (state.lyrics.loading && state.lyrics.trackKey === key) return;
  if (state.lyrics.loadedKey === key && (state.lyrics.synced.length > 0 || state.lyrics.plain)) return;

  state.lyrics = { trackKey: key, loading: true, synced: [], plain: '', message: '', current: -1 };
  renderLyrics();

  try {
    const result = await window.api.lyrics(track);
    if (state.lyrics.trackKey !== key) return;
    state.lyrics.loading = false;
    state.lyrics.loadedKey = key;
    if (result.ok && result.synced) {
      state.lyrics.synced = parseLrc(result.synced);
      state.lyrics.plain = state.lyrics.synced.length === 0 ? result.plain || '' : '';
    } else if (result.ok && result.plain) {
      state.lyrics.plain = result.plain;
    } else {
      state.lyrics.message = result.message || '';
    }
  } catch {
    if (state.lyrics.trackKey !== key) return;
    state.lyrics.loading = false;
    state.lyrics.loadedKey = key;
    state.lyrics.message = 'Paroles indisponibles.';
  }

  renderLyrics();
  renderLyricsHighlight();
}

function parseLrc(text) {
  const lines = [];
  String(text)
    .split('\n')
    .forEach((raw) => {
      const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
      const content = raw.replace(/\[[^\]]+\]/g, '').trim();
      if (!content || stamps.length === 0) return;
      stamps.forEach((stamp) => {
        lines.push({ time: Number(stamp[1]) * 60 + Number(stamp[2]), text: content });
      });
    });
  return lines.sort((a, b) => a.time - b.time);
}

/* ---------------- Modales ---------------- */

function openSetup() {
  openModal('setup-modal');
  setTimeout(() => $('setup-key').focus(), 60);
  localStorage.setItem('ytm-setup-seen', '1');
}

async function saveKey(input, error, modal) {
  const key = input.value.trim();
  error.textContent = '';
  if (key.length < 20) {
    error.textContent = 'La clé semble trop courte. Copie la clé complète depuis Google Cloud.';
    return;
  }

  const button = modal === 'setup-modal' ? $('setup-save') : $('settings-save');
  button.disabled = true;
  button.textContent = 'Vérification…';

  try {
    const result = await window.api.setKey(key);
    if (result.ok) {
      state.hasKey = true;
      input.value = '';
      closeModal(modal);
      applyConfig(await window.api.config());
      loadPopular(true);
      showToast('Clé API enregistrée. La recherche est active.');
    } else {
      state.hasKey = Boolean(result.hasKey);
      error.textContent = result.message || 'Clé refusée par YouTube.';
    }
  } catch {
    error.textContent = 'Impossible de vérifier la clé. Vérifie ta connexion.';
  } finally {
    button.disabled = false;
    button.textContent = 'Enregistrer et tester';
    renderHome();
  }
}

function openSettings() {
  $('settings-key').value = '';
  $('settings-key').placeholder = state.hasKey ? 'Clé déjà enregistrée — colle une nouvelle clé pour la remplacer' : 'AIza…';
  $('settings-error').textContent = '';
  openModal('settings-modal');
}

/* ---------------- Événements ---------------- */

function bind() {
  $('wc-min').addEventListener('click', () => window.api.minimize());
  $('wc-max').addEventListener('click', () => window.api.toggleMaximize());
  $('wc-close').addEventListener('click', () => window.api.closeWindow());
  $('btn-settings').addEventListener('click', openSettings);
  $('btn-login').addEventListener('click', login);
  $('side-login').addEventListener('click', login);
  $('np-login').addEventListener('click', login);

  document.querySelectorAll('.nav-item').forEach((button) => {
    button.addEventListener('click', () => setView(button.dataset.view));
  });

  document.querySelectorAll('.side-item').forEach((button) => {
    button.addEventListener('click', () => {
      state.libraryTab = button.dataset.lib === 'history' ? 'history' : 'favorites';
      setView('library');
      renderLibrary();
    });
  });

  document.querySelectorAll('[data-goto]').forEach((button) => {
    button.addEventListener('click', () => {
      state.libraryTab = button.dataset.goto === 'library' ? state.libraryTab : 'favorites';
      setView('library');
    });
  });

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.libraryTab = tab.dataset.tab;
      renderLibrary();
    });
  });

  $('refresh-home').addEventListener('click', () => {
    loadPopular(true);
    showToast('Tendances actualisées.');
  });
  $('banner-key').addEventListener('click', openSetup);
  $('setup-console').addEventListener('click', () =>
    window.api.openExternal(state.config ? state.config.urls.console : 'https://console.cloud.google.com/')
  );
  $('settings-console').addEventListener('click', () =>
    window.api.openExternal(state.config ? state.config.urls.console : 'https://console.cloud.google.com/')
  );
  $('setup-skip').addEventListener('click', () => closeModal('setup-modal'));
  $('setup-save').addEventListener('click', () => saveKey($('setup-key'), $('setup-error'), 'setup-modal'));
  $('settings-save').addEventListener('click', () => {
    if (!$('settings-key').value.trim()) {
      $('settings-error').textContent = 'Colle une nouvelle clé pour la remplacer.';
      return;
    }
    saveKey($('settings-key'), $('settings-error'), 'settings-modal');
  });
  $('setup-key').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') saveKey($('setup-key'), $('setup-error'), 'setup-modal');
  });
  $('settings-key').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') saveKey($('settings-key'), $('settings-error'), 'settings-modal');
  });

  document.querySelectorAll('[data-close]').forEach((button) => {
    button.addEventListener('click', () => closeModal(button.dataset.close));
  });
  document.querySelectorAll('.modal').forEach((modal) => {
    modal.addEventListener('click', (event) => {
      if (event.target === modal) closeModal(modal.id);
    });
  });

  $('settings-login').addEventListener('click', login);
  $('settings-folder').addEventListener('click', () => window.api.openFolder());
  $('settings-topmost').addEventListener('change', (event) => window.api.setTopmost(event.target.checked));
  $('settings-devtools').addEventListener('click', () => window.api.devTools());

  $('swatches').addEventListener('click', async (event) => {
    const swatch = event.target.closest('.swatch');
    if (!swatch) return;
    applyAccent(swatch.dataset.accent);
    await window.api.setAccent(swatch.dataset.accent);
  });

  $('clear-history').addEventListener('click', async () => {
    if (!window.confirm('Effacer tout l’historique ?')) return;
    await window.api.clearHistory();
    showToast('Historique effacé.');
  });

  $('title-search').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') doSearch($('title-search').value);
    if (event.key === 'Escape') $('title-search').value = '';
  });
  $('title-search').addEventListener('focus', () => {
    if ($('title-search').value) $('title-search').select();
  });
  $('search-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') doSearch($('search-input').value);
  });
  $('search-btn').addEventListener('click', () => doSearch($('search-input').value));

  $('hero-play').addEventListener('click', () => {
    if (state.popular[0]) playTrack(state.popular[0], state.popular);
  });
  $('hero-fav').addEventListener('click', () => {
    if (state.popular[0]) toggleFavorite(state.popular[0]);
  });

  bindTransport('pb');
  bindTransport('np');

  $('pb-seek').addEventListener('input', onSeekInput);
  $('pb-seek').addEventListener('change', onSeekCommit);
  $('np-seek').addEventListener('input', onSeekInput);
  $('np-seek').addEventListener('change', onSeekCommit);

  $('pb-volume').addEventListener('input', (event) => {
    paintRange(event.target);
    window.api.volume(Number(event.target.value) / 100);
  });
  $('pb-mute').addEventListener('click', () => window.api.mute());

  $('pb-lyrics').addEventListener('click', openNowPlaying);
  $('pb-expand').addEventListener('click', openNowPlaying);
  $('np-close').addEventListener('click', closeNowPlaying);
  $('np-lyrics-toggle').addEventListener('click', () => {
    state.lyricsVisible = !state.lyricsVisible;
    if (state.lyricsVisible) {
      loadLyrics();
      $('lyrics-lines').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    renderPlayer();
  });

  $('pb-queue').addEventListener('click', toggleQueue);
  $('np-queue').addEventListener('click', () => {
    closeNowPlaying();
    state.queueOpen = true;
    renderQueue();
  });
  $('queue-close').addEventListener('click', () => {
    state.queueOpen = false;
    renderQueue();
  });

  const favoriteCurrent = () => {
    if (currentTrack()) toggleFavorite(currentTrack());
  };
  $('pb-fav').addEventListener('click', favoriteCurrent);
  $('np-fav').addEventListener('click', favoriteCurrent);

  $('pb-play').addEventListener('click', togglePlayback);
  $('np-play').addEventListener('click', togglePlayback);
  $('pb-next').addEventListener('click', () => window.api.next());
  $('np-next').addEventListener('click', () => window.api.next());
  $('pb-prev').addEventListener('click', () => window.api.previous());
  $('np-prev').addEventListener('click', () => window.api.previous());
  $('pb-shuffle').addEventListener('click', () => window.api.shuffle());
  $('np-shuffle').addEventListener('click', () => window.api.shuffle());
  $('pb-repeat').addEventListener('click', () => window.api.repeat());
  $('np-repeat').addEventListener('click', () => window.api.repeat());

  document.addEventListener('keydown', onKeydown);

  window.api.onConfig((config) => applyConfig(config));
  window.api.onPlayer((player) => {
    const previousTrack = state.player.track;
    state.player = { ...state.player, ...player };
    state.lastPlayerAt = performance.now();
    if (!state.seeking) state.displayTime = state.player.time;
    if (player.track && (!previousTrack || previousTrack.videoId !== player.track.videoId)) {
      state.lyrics = { trackKey: '', loading: false, synced: [], plain: '', message: '', current: -1 };
      if (state.nowPlaying && state.lyricsVisible) loadLyrics();
    }
    renderPlayer();
  });
  window.api.onLibrary((library) => {
    state.favorites = library.favorites || [];
    state.history = library.history || [];
    state.favoriteIds = new Set(state.favorites.map((track) => track.videoId).filter(Boolean));
    renderHome();
    renderSearch();
    renderLibrary();
    renderPlayer();
  });
  window.api.onWindowState((windowState) => {
    document.body.classList.toggle('maximized', Boolean(windowState.maximized));
  });

  window.addEventListener('error', (event) => {
    window.api.reportError(`${event.message} @ ${event.filename}:${event.lineno}`);
  });
  window.addEventListener('unhandledrejection', (event) => {
    window.api.reportError(`Promesse : ${event.reason}`);
  });
}

function bindTransport(prefix) {
  // Les boutons sont déjà câblés dans bind() pour éviter les doublons.
  void prefix;
}

function togglePlayback() {
  window.api.toggle().catch(() => showToast('Lecteur indisponible.'));
}

function onSeekInput(event) {
  state.seeking = true;
  const input = event.target;
  const ratio = Number(input.value) / 1000;
  const duration = state.player.duration || 0;
  state.displayTime = ratio * duration;
  $('pb-time').textContent = formatTime(state.displayTime);
  $('np-time').textContent = formatTime(state.displayTime);
  paintRange(input);
  const other = input.id === 'pb-seek' ? $('np-seek') : $('pb-seek');
  other.value = input.value;
  paintRange(other);
}

function onSeekCommit(event) {
  const ratio = Number(event.target.value) / 1000;
  const duration = state.player.duration || 0;
  window.api.seek(ratio * duration);
  state.player.time = ratio * duration;
  state.displayTime = state.player.time;
  state.seeking = false;
  state.lastPlayerAt = performance.now();
  renderPlayer();
}

function openNowPlaying() {
  state.nowPlaying = true;
  state.lyricsVisible = true;
  $('now-playing').hidden = false;
  $('now-playing').scrollTop = 0;
  renderPlayer();
  renderLyrics();
  loadLyrics();
}

function closeNowPlaying() {
  state.nowPlaying = false;
  $('now-playing').hidden = true;
}

function toggleQueue() {
  state.queueOpen = !state.queueOpen;
  renderQueue();
}

function onKeydown(event) {
  const tag = event.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  if (event.key === 'Escape') {
    const modal = document.querySelector('.modal:not([hidden])');
    if (modal) {
      closeModal(modal.id);
      return;
    }
    if (state.nowPlaying) {
      closeNowPlaying();
      return;
    }
    if (state.queueOpen) {
      state.queueOpen = false;
      renderQueue();
    }
    return;
  }

  if (event.ctrlKey && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    $('title-search').focus();
    return;
  }

  if (event.code === 'Space') {
    // Un bouton déjà focalisé gère lui-même la touche Espace.
    if (tag === 'BUTTON') return;
    event.preventDefault();
    togglePlayback();
    return;
  }

  if (event.key === 'ArrowRight') {
    event.preventDefault();
    const time = Math.min(state.player.duration || 0, state.player.time + 5);
    window.api.seek(time);
    return;
  }

  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    const time = Math.max(0, state.player.time - 5);
    window.api.seek(time);
    return;
  }

  if (event.key.toLowerCase() === 'm') {
    window.api.mute();
    return;
  }

  if (event.key.toLowerCase() === 'q') {
    toggleQueue();
    return;
  }

  if (event.key.toLowerCase() === 'f' && currentTrack()) {
    toggleFavorite(currentTrack());
  }
}

/* ---------------- Boucle d'affichage ---------------- */

function tick() {
  if (!state.player.playing || state.seeking) {
    renderLyricsHighlight();
    return;
  }

  const elapsed = (performance.now() - state.lastPlayerAt) / 1000;
  const duration = state.player.duration || 0;
  const time = Math.min(duration > 0 ? duration : Infinity, state.player.time + elapsed);
  state.displayTime = time;

  $('pb-time').textContent = formatTime(time);
  $('np-time').textContent = formatTime(time);

  const ratio = duration > 0 ? Math.min(1000, (time / duration) * 1000) : 0;
  if (!state.seeking) {
    $('pb-seek').value = String(ratio);
    $('np-seek').value = String(ratio);
    paintRange($('pb-seek'));
    paintRange($('np-seek'));
  }

  renderLyricsHighlight();
}

async function init() {
  bind();

  try {
    const config = await window.api.config();
    applyConfig(config);
    if (config.hasKey) {
      loadPopular();
    } else {
      renderHome();
      if (localStorage.getItem('ytm-setup-seen') !== '1') {
        setTimeout(openSetup, 650);
      }
    }
  } catch (error) {
    showToast('Configuration indisponible.');
    window.api.reportError(`Config : ${error.message}`);
  }

  setInterval(tick, 250);
  window.api.ready();
}

init();
