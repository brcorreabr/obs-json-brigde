import { config } from '../config/env.js';
import { getLatestRiftState } from './riftProxy.js';
import { zoneSlugFromState } from '../config/zones.js';

let riftSessionId = null;
let riftKicked = false;

let lastRiftPlayers = [];

function byLevelDesc(a, b) {
  return (b.level ?? 0) - (a.level ?? 0);
}

export function getTopRiftPlayers(count) {
  return [...lastRiftPlayers].sort(byLevelDesc).slice(0, count);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function requestJson(url, { method = 'GET', headers = {}, body } = {}) {
  const response = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(config.polling.timeoutMs),
  });

  if (!response.ok) {
    let detail = '';
    try {
      detail = (await response.json()).message ?? '';
    } catch {
    }
    throw new HttpError(response.status, `HTTP Status ${response.status}${detail ? ` - ${detail}` : ''}`);
  }

  const data = await response.json();
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Resposta não é um objeto JSON');
  }
  return data;
}

export async function fetchRiftProfile(login) {
  if (!config.riftstream) return null;
  try {
    return await requestJson(`${config.riftstream.apiUrl}/api/profile/${encodeURIComponent(login)}`);
  } catch (error) {
    console.error(`[JSON Service] Falha ao obter o perfil de "${login}": ${error.message}`);
    return null;
  }
}

export function mapRiftState(state) {
  if (!state.live) {
    lastRiftPlayers = [];
    return { live: false };
  }

  lastRiftPlayers = Array.isArray(state.players) ? state.players.filter((p) => p?.name) : [];
  return { live: true, zona: zoneSlugFromState(state) };
}

async function fetchRiftstreamData() {
  if (riftKicked) return null;

  const { channel, key, apiUrl } = config.riftstream;
  const base = `${apiUrl}/api/overlay/${encodeURIComponent(channel)}`;

  if (!riftSessionId) {
    const session = await requestJson(`${base}/session`, {
      method: 'POST',
      headers: { 'X-Overlay-Key': key },
      body: {},
    });
    riftSessionId = session.sessionId;
    console.log(`[JSON Service] Sessão RiftStream aberta para o canal "${channel}".`);
  }

  try {
    const state = await requestJson(`${base}/state`, {
      headers: { 'X-Overlay-Key': key, 'X-Overlay-Session': riftSessionId },
    });
    return mapRiftState(state);
  } catch (error) {
    if (error.status === 409) {
      riftKicked = true;
      riftSessionId = null;
      console.error('[JSON Service] O overlay foi aberto em outro lugar. Leitura do RiftStream pausada; reinicie a bridge para retomar.');
      return null;
    }
    if (error.status === 401) riftSessionId = null;
    throw error;
  }
}

let waitingLogged = false;

function readProxyData() {
  const latest = getLatestRiftState();
  if (!latest) {
    if (!waitingLogged) {
      console.log('[JSON Service] Aguardando o overlay no OBS buscar o estado pelo proxy...');
      waitingLogged = true;
    }
    return null;
  }
  if (Date.now() - latest.at > config.riftProxy.staleAfterMs) {
    lastRiftPlayers = [];
    return { live: false };
  }
  return mapRiftState(latest.state);
}

export async function fetchOverlayData() {
  try {
    if (config.riftProxy) {
      return readProxyData();
    }
    if (config.riftstream) {
      return await fetchRiftstreamData();
    }
    return await requestJson(config.polling.url);
  } catch (error) {
    console.error(`[JSON Service] Falha ao obter dados: ${error.message}`);
    return null;
  }
}
