'use strict';

(() => {
  const api = window.api;
  const $ = (id) => document.getElementById(id);
  const panels = Array.from(document.querySelectorAll('.panel'));

  let status = null;
  let toastTimer = null;
  let splashTimer = null;
  let splashStartedAt = 0;

  function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('visible'), 2600);
  }

  function formatDuration(totalSeconds) {
    if (totalSeconds < 60) {
      return `${totalSeconds} s`;
    }
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes} min ${String(seconds).padStart(2, '0')} s`;
  }

  function stopSplashClock() {
    clearInterval(splashTimer);
    splashTimer = null;
  }

  function startSplashClock() {
    stopSplashClock();
    splashStartedAt = Date.now();
    $('splash-skip').hidden = true;
    $('splash-elapsed').textContent = '';
    splashTimer = setInterval(() => {
      const seconds = Math.floor((Date.now() - splashStartedAt) / 1000);
      $('splash-elapsed').textContent = seconds >= 3 ? `Temps écoulé : ${formatDuration(seconds)}` : '';
      if (seconds >= 15) {
        $('splash-skip').hidden = false;
      }
    }, 1000);
  }

  function signCommands(folder) {
    const target = folder ? `"${folder}"` : '"C:\\Program Files\\Prime Video Desktop"';
    return [
      'pip install castlabs-evs',
      'python -m castlabs_evs.account signup',
      `python -m castlabs_evs.vmp sign-pkg ${target}`,
    ].join('\n');
  }

  function updateDrm(drmInfo, probe) {
    const badge = $('drm-badge');
    const text = $('drm-text');

    if (!badge || !text) {
      return;
    }

    badge.className = 'badge';
    const state = drmInfo ? drmInfo.state : '';

    if (probe) {
      if (probe.widevine) {
        badge.classList.add('ok');
        badge.textContent = 'Widevine prêt';
        text.textContent = `Widevine répond${probe.robustness ? ` (${probe.robustness})` : ''}. La lecture exige aussi la signature VMP gratuite décrite ci-dessous.`;
      } else {
        badge.classList.add('bad');
        badge.textContent = 'Indisponible';
        text.textContent = `Widevine ne répond pas${probe.error ? ` : ${probe.error}` : ''}. Vérifiez la signature VMP et la connexion.`;
      }
      return;
    }

    if (state === 'installing') {
      badge.textContent = 'Installation…';
      text.textContent = 'Téléchargement du module Widevine (une seule fois). L’opération peut prendre 1 à 2 minutes.';
      return;
    }

    if (state === 'ready') {
      badge.classList.add('ok');
      badge.textContent = 'Installé';
      text.textContent = 'Module Widevine installé. La vérification réelle se fait à l’ouverture d’une page Prime Video.';
      return;
    }

    if (state === 'timeout') {
      badge.classList.add('bad');
      badge.textContent = 'Délai dépassé';
      text.textContent = `${drmInfo.message} Vérifiez la connexion, puis redémarrez l’application.`;
      return;
    }

    if (state === 'skipped') {
      badge.classList.add('bad');
      badge.textContent = 'Non installé';
      text.textContent = 'Installation ignorée. La lecture des vidéos sera indisponible tant que le module n’est pas installé.';
      return;
    }

    if (state === 'error') {
      badge.classList.add('bad');
      badge.textContent = 'Module absent';
      text.textContent = drmInfo.message || 'Le module Widevine n’a pas pu être installé.';
      return;
    }

    badge.textContent = 'Vérification…';
    text.textContent = 'Vérification du module Widevine…';
  }

  function fillDrmDetails(info) {
    const element = $('drm-details');
    if (!element) {
      return;
    }

    const cdm = info && info.diagnostics ? info.diagnostics.cdm : null;
    if (!cdm) {
      element.textContent = '';
      return;
    }

    const lines = [];
    lines.push(`Statut du CDM : ${cdm.status || 'inconnu'}${cdm.version ? ` · version ${cdm.version}` : ''}`);
    if (cdm.dir) {
      lines.push(`Dossier : ${cdm.dir}`);
    }
    if (cdm.versions && cdm.versions.length) {
      lines.push(`Versions présentes : ${cdm.versions.join(', ')}`);
    }
    if (cdm.marker) {
      lines.push(`Marqueur : ${cdm.marker}`);
    }
    if (cdm.error) {
      lines.push(`Erreur : ${cdm.error}`);
    }
    element.textContent = lines.join('\n');
  }

  function fillSettings(data) {
    const info = data || status;

    if (!info) {
      return;
    }

    if (info.version) {
      $('app-version').textContent = info.version;
    }
    if (info.dataDir) {
      $('data-dir').textContent = info.dataDir;
    }

    $('sign-commands').textContent = signCommands(info.exeDir);
    $('topmost').checked = Boolean(info.settings && info.settings.alwaysOnTop);
    updateDrm(info.drm, info.probe);
    fillDrmDetails(info);
  }

  function showPanel(name, data) {
    if (name === 'splash') {
      startSplashClock();
    } else {
      stopSplashClock();
    }

    panels.forEach((element) => element.classList.toggle('visible', element.dataset.panel === name));

    if (name === 'settings') {
      fillSettings(data);
    } else if (name === 'error') {
      $('error-title').textContent = data.title || 'Erreur';
      const details = [data.message, data.detail].filter(Boolean).join('\n');
      $('error-text').textContent = details;
      $('error-text').style.whiteSpace = 'pre-line';
    } else if (name === 'drm') {
      $('drm-error-text').textContent = data.message || '';
      $('drm-host-text').textContent = data.host || '';
      $('drm-host-text').hidden = !data.host;
    }
  }

  function hidePanels() {
    stopSplashClock();
    panels.forEach((element) => element.classList.remove('visible'));
  }

  function applyState(state) {
    document.body.classList.toggle('loading', Boolean(state.loading));
    document.body.classList.toggle('maximized', Boolean(state.maximized));
    document.body.classList.toggle('fullscreen', Boolean(state.fullscreen));

    $('page-title').textContent = state.title || 'Prime Video';
    $('page-title').title = state.title || '';
    $('nav-back').disabled = !state.canGoBack;
    $('nav-forward').disabled = !state.canGoForward;
    $('nav-reload').title = state.loading ? 'Arrêter le chargement' : 'Recharger (F5)';
    $('wc-max').title = state.maximized ? 'Restaurer' : 'Agrandir';

    const pin = $('btn-pin');
    pin.classList.toggle('active', Boolean(state.topmost));
    pin.setAttribute('aria-pressed', String(Boolean(state.topmost)));
    $('topmost').checked = Boolean(state.topmost);
  }

  function applyStatus(next) {
    status = next;
    if (document.querySelector('.panel[data-panel="settings"].visible')) {
      fillSettings(next);
    }
    updateDrm(next.drm, next.probe);
  }

  // Navigation et fenêtre
  $('nav-back').addEventListener('click', () => api.go('back'));
  $('nav-forward').addEventListener('click', () => api.go('forward'));
  $('nav-home').addEventListener('click', () => api.go('home'));
  $('nav-reload').addEventListener('click', () => {
    const loading = document.body.classList.contains('loading');
    api.go(loading ? 'stop' : 'reload');
  });

  $('wc-min').addEventListener('click', () => api.minimize());
  $('wc-max').addEventListener('click', () => api.toggleMaximize());
  $('wc-close').addEventListener('click', () => api.closeWindow());

  $('btn-settings').addEventListener('click', () => api.openSettings());
  $('btn-pin').addEventListener('click', () => {
    api.setTopmost(!$('btn-pin').classList.contains('active'));
  });

  // Bienvenue
  $('welcome-start').addEventListener('click', () => api.start());
  $('welcome-settings').addEventListener('click', () => api.openSettings());

  // Paramètres
  panels
    .filter((element) => element.dataset.panel === 'settings')
    .forEach(() => {});

  document.querySelectorAll('[data-close]').forEach((button) => {
    button.addEventListener('click', () => api.closePanel());
  });

  $('topmost').addEventListener('change', (event) => {
    api.setTopmost(event.target.checked);
  });

  $('check-drm').addEventListener('click', async () => {
    const button = $('check-drm');
    button.disabled = true;
    button.textContent = 'Vérification…';
    try {
      const result = await api.checkDrm();
      status = result.status;
      updateDrm(result.status.drm, result.probe);
      toast(result.probe && result.probe.widevine ? 'Widevine répond correctement.' : 'Widevine ne répond pas.');
    } catch {
      toast('Échec de la vérification.');
    } finally {
      button.disabled = false;
      button.textContent = 'Vérifier Widevine';
    }
  });

  $('copy-sign').addEventListener('click', () => {
    api.copy($('sign-commands').textContent);
    toast('Commandes copiées.');
  });

  $('evs-link').addEventListener('click', () => {
    const url = (status && status.urls && status.urls.evs) || 'https://github.com/castlabs/electron-releases/wiki/EVS';
    api.openExternal(url);
  });

  $('devtools').addEventListener('click', () => api.devTools());
  $('open-folder').addEventListener('click', () => api.openFolder());

  $('reset').addEventListener('click', async () => {
    const ok = window.confirm(
      'Réinitialiser la session ?\n\nLes cookies, la connexion au compte et le cache seront supprimés.'
    );
    if (!ok) {
      return;
    }
    const result = await api.resetSession();
    toast(result && result.ok ? 'Session réinitialisée.' : 'La réinitialisation a échoué.');
  });

  // Démarrage et module de lecture
  $('splash-skip').addEventListener('click', () => api.skipDrm());
  $('restart-app').addEventListener('click', () => api.restart());
  $('open-logs').addEventListener('click', () => api.openLogs());

  // Erreurs
  $('error-retry').addEventListener('click', () => api.retry());
  $('error-settings').addEventListener('click', () => api.openSettings());
  $('drm-restart').addEventListener('click', () => api.restart());
  $('drm-continue').addEventListener('click', () => api.continueAnyway());
  $('drm-settings').addEventListener('click', () => api.openSettings());

  api.onPanel((data) => showPanel(data.name, data));
  api.onHide(() => hidePanels());
  api.onState((state) => applyState(state));
  api.onStatus((next) => applyStatus(next));
  api.onToast((message) => toast(message));

  if (document.querySelector('.panel[data-panel="splash"].visible')) {
    startSplashClock();
  }
})();
