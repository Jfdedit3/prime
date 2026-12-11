'use strict';

// Recherche et tendances via l'API web publique de YouTube Music.
// Aucune clé API, aucun compte : on utilise le même point d'entrée que le site.

const API_ROOT = 'https://music.youtube.com/youtubei/v1';
const CLIENT_VERSION = '1.20241127.01.00';
const CONTEXT = {
  client: {
    clientName: 'WEB_REMIX',
    clientVersion: CLIENT_VERSION,
    hl: 'fr',
    gl: 'FR',
  },
};
// Filtre « Chansons » de la recherche YouTube Music.
const SONG_FILTER = 'EgWKAQIIAWoSEAQQAxAFEAkQChAQEBUQDhAR';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
const CACHE_TTL = 30 * 60 * 1000;
const TYPE_LABELS = /^(titre|song|chanson|vidéo|video|single|album|ep)$/i;

let popularCache = { at: 0, items: [] };

function textOf(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value.simpleText === 'string') return value.simpleText;
  if (Array.isArray(value.runs)) {
    return value.runs.map((run) => (run && typeof run.text === 'string' ? run.text : '')).join('');
  }
  return '';
}

function thumbnailOf(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8) return '';
  if (Array.isArray(value.thumbnails)) {
    const url = value.thumbnails[value.thumbnails.length - 1]?.url || '';
    if (url.startsWith('https://')) return url;
    if (url.startsWith('//')) return `https:${url}`;
  }
  for (const nested of Object.values(value)) {
    const found = thumbnailOf(nested, depth + 1);
    if (found) return found;
  }
  return '';
}

function videoIdOf(renderer) {
  const candidates = [
    renderer.playlistItemData?.videoId,
    renderer.videoId,
    renderer.navigationEndpoint?.watchEndpoint?.videoId,
    renderer.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
      ?.playNavigationEndpoint?.watchEndpoint?.videoId,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && /^[\w-]{11}$/.test(candidate)) return candidate;
  }

  const runs = renderer.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
  for (const run of runs) {
    const candidate = run?.navigationEndpoint?.watchEndpoint?.videoId;
    if (typeof candidate === 'string' && /^[\w-]{11}$/.test(candidate)) return candidate;
  }

  return '';
}

function parseResponsive(renderer) {
  const columns = (renderer.flexColumns || []).map(
    (column) => column.musicResponsiveListItemFlexColumnRenderer?.text
  );
  const title = textOf(columns[0]).trim();
  const videoId = videoIdOf(renderer);
  if (!title || !videoId) return null;

  const subtitle = textOf(columns[1]).trim();
  const parts = subtitle
    .split(/\s*•\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  const durationText = parts.find((part) => /^\d{1,2}:\d{2}$/.test(part)) || '';
  const duration = durationText
    ? durationText.split(':').reduce((total, value) => total * 60 + Number(value), 0)
    : 0;

  const artistRuns = (columns[1]?.runs || [])
    .filter((run) => run?.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC'))
    .map((run) => run.text)
    .filter(Boolean);
  let artist = artistRuns.join(' & ');

  if (!artist) {
    artist =
      parts.find(
        (part) =>
          !TYPE_LABELS.test(part) &&
          !/^\d{1,2}:\d{2}$/.test(part) &&
          !/(lectures|views|plays)/i.test(part)
      ) || '';
  }

  if (!artist) {
    const label =
      renderer.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
        ?.accessibilityPlayData?.accessibilityData?.label || '';
    const cleaned = label.replace(/^(Lire|Play)\s+/i, '').trim();
    if (cleaned.toLowerCase().startsWith(title.toLowerCase())) {
      artist = cleaned.slice(title.length).replace(/^\s*[-–—]\s*/, '').trim();
    }
  }

  return {
    videoId,
    title: title.slice(0, 300),
    artist: (artist || 'Artiste inconnu').slice(0, 200),
    artwork: thumbnailOf(renderer.thumbnail),
    duration,
  };
}

function parseYtmItems(raw, limit = 30) {
  const items = [];
  const seen = new Set();
  let visited = 0;

  const visit = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 60 || visited++ > 100000 || items.length >= limit) {
      return;
    }

    if (node.musicResponsiveListItemRenderer) {
      const track = parseResponsive(node.musicResponsiveListItemRenderer);
      if (track && !seen.has(track.videoId)) {
        seen.add(track.videoId);
        items.push(track);
      }
      return;
    }

    for (const value of Object.values(node)) visit(value, depth + 1);
  };

  visit(raw);
  return items;
}

async function ytmRequest(endpoint, body) {
  const response = await fetch(`${API_ROOT}/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': USER_AGENT,
    },
    body: JSON.stringify({ context: CONTEXT, ...body }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error(`YouTube Music a répondu ${response.status}.`);
  }

  const data = await response.json();
  if (data.error) {
    throw new Error('YouTube Music a refusé la requête.');
  }
  return data;
}

async function searchMusic(query) {
  const text = String(query || '').trim();
  if (text.length < 2) {
    return { ok: true, items: [] };
  }

  try {
    let data = await ytmRequest('search', { query: text, params: SONG_FILTER });
    let items = parseYtmItems(data, 25);

    if (items.length < 3) {
      data = await ytmRequest('search', { query: text });
      items = parseYtmItems(data, 25);
    }

    return { ok: true, items };
  } catch (error) {
    return {
      ok: false,
      code: 'network',
      message: error.message || 'Recherche YouTube Music indisponible.',
    };
  }
}

async function popularMusic() {
  if (Date.now() - popularCache.at < CACHE_TTL && popularCache.items.length > 0) {
    return { ok: true, items: popularCache.items };
  }

  try {
    let data = await ytmRequest('browse', { browseId: 'FEmusic_charts' });
    let items = parseYtmItems(data, 12).filter((item) => item.duration > 0);

    if (items.length < 6) {
      data = await ytmRequest('search', { query: 'top hits', params: SONG_FILTER });
      items = parseYtmItems(data, 12);
    }

    popularCache = { at: Date.now(), items };
    return { ok: true, items };
  } catch (error) {
    return {
      ok: false,
      code: 'network',
      message: error.message || 'Tendances YouTube Music indisponibles.',
    };
  }
}

module.exports = { searchMusic, popularMusic, parseYtmItems };
