import { config } from '../config/env.js';
import { getLatestRiftState } from './riftProxy.js';
import { zoneSlugFromState } from '../config/zones.js';

let riftSessionId = null;
let riftKicked = false;

let lastRiftPlayers = [];
let lastRiftPlayersAt = 0;
let lastRiftLive = false;

function byLevelDesc(a, b) {
  return (b.level ?? 0) - (a.level ?? 0);
}

export function getTopRiftPlayers(count) {
  return [...lastRiftPlayers].sort(byLevelDesc).slice(0, count);
}

// Nomes de quem está no jogo agora (vazio com o jogo offline).
export function getRiftPlayerNames() {
  return lastRiftPlayers.map((p) => String(p.name));
}

// Vivo = está no jogo agora e sem contagem de renascimento pendente
// (reviveIn em segundos, descontado o tempo desde que o estado chegou).
// O jogo está no ar e o estado é recente (sem isso, "não está vivo" não quer dizer nada).
export function isRiftOnline(now = Date.now(), maxAgeMs = 60000) {
  return lastRiftLive && now - lastRiftPlayersAt <= maxAgeMs;
}

export function isRiftPlayerAlive(login, now = Date.now()) {
  const key = String(login ?? '').toLowerCase();
  if (!key) return false;
  const player = lastRiftPlayers.find((p) => String(p.name).toLowerCase() === key);
  if (!player) return false;
  const left = Math.max(0, Number(player.reviveIn) || 0) - (now - lastRiftPlayersAt) / 1000;
  return left <= 0;
}

// Quem está jogando agora no canal, pela API pública (sem sessão do overlay):
// GET <api>/api/ranking/channel/<canal> traz online e a lista "now" de jogadores.
// Devolve { online, players: Set<login/nome em minúsculas> }; erro de rede/HTTP lança.
const PLAYERS_NOW_TIMEOUT_MS = 5000;
export async function fetchRiftPlayersNow(channel) {
  if (!config.riftstream || !channel) throw new Error('RiftStream não configurado');
  const data = await requestJson(
    `${config.riftstream.apiUrl}/api/ranking/channel/${encodeURIComponent(channel)}`,
    { timeoutMs: PLAYERS_NOW_TIMEOUT_MS },
  );
  const players = new Set();
  for (const p of Array.isArray(data.now) ? data.now : []) {
    for (const name of [p?.login, p?.name]) if (name) players.add(String(name).toLowerCase());
  }
  return { online: Boolean(data.online), players };
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Perfis podem demorar mais que as outras chamadas, e o rodízio pede os mesmos
// jogadores várias vezes por minuto: limite próprio e cache curto.
const PROFILE_TIMEOUT_MS = 8000;
const PROFILE_TTL_MS = 60_000;
const profileCache = new Map();
const profileInFlight = new Map();

// "fetch failed" sozinho não diz nada: acrescenta o motivo real (ECONNRESET, ETIMEDOUT...).
export function errorDetail(error) {
  if (error?.name === 'TimeoutError') return `sem resposta no tempo limite (${error.message})`;
  const cause = error?.cause?.errors?.[0] ?? error?.cause;
  const code = cause?.code;
  const msg = cause?.message;
  const reason = code && msg && !msg.includes(code) ? `${code}: ${msg}` : (msg || code);
  return reason && !String(error.message).includes(reason) ? `${error.message} (${reason})` : String(error?.message ?? error);
}

async function requestJson(url, { method = 'GET', headers = {}, body, timeoutMs = config.polling.timeoutMs } = {}) {
  const response = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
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
  const key = String(login).toLowerCase();
  const cached = profileCache.get(key);
  if (cached && Date.now() - cached.at < PROFILE_TTL_MS) return cached.data;
  // Pedidos simultâneos do mesmo perfil compartilham a mesma requisição.
  if (profileInFlight.has(key)) return profileInFlight.get(key);

  const request = (async () => {
    try {
      const data = await requestJson(
        `${config.riftstream.apiUrl}/api/profile/${encodeURIComponent(login)}`,
        { timeoutMs: PROFILE_TIMEOUT_MS },
      );
      profileCache.set(key, { data, at: Date.now() });
      return data;
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) {
        // Jogador sem perfil: guarda o "não existe" para não perguntar de novo a cada rodízio.
        if (!cached) console.warn(`[JSON Service] "${login}" não tem perfil no RiftStream (404).`);
        profileCache.set(key, { data: null, at: Date.now() });
        return null;
      }
      const stale = cached ? ' Usando o perfil guardado anteriormente.' : '';
      console.error(`[JSON Service] Falha ao obter o perfil de "${login}": ${errorDetail(error)}.${stale}`);
      return cached ? cached.data : null;
    } finally {
      profileInFlight.delete(key);
    }
  })();
  profileInFlight.set(key, request);
  return request;
}

export function mapRiftState(state, at = Date.now()) {
  lastRiftPlayersAt = at;
  lastRiftLive = Boolean(state.live);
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
    lastRiftLive = false;
    return { live: false };
  }
  return mapRiftState(latest.state, latest.at);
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
    console.error(`[JSON Service] Falha ao obter dados: ${errorDetail(error)}`);
    return null;
  }
}
