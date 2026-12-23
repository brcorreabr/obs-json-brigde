import fs from 'node:fs';
import crypto from 'node:crypto';
import { config } from '../config/env.js';

const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const PLAYING_URL = 'https://api.spotify.com/v1/me/player/currently-playing?additional_types=episode';
const SCOPE = 'user-read-currently-playing';
const TOKEN_FILE = new URL('../../data/spotify-token.json', import.meta.url);
const LIMIT_FILE = new URL('../../data/spotify-limite.json', import.meta.url);
const REQUEST_TIMEOUT_MS = 8000;
const PENDING_LOGIN_TTL_MS = 10 * 60 * 1000;
const MAX_TIMER_MS = 2 ** 31 - 1;

let refreshToken = loadRefreshToken();
let accessToken = null;
let accessExpiresAt = 0;
let pendingLogin = null;
let pollTimer = null;
let warnedLogin = false;
let blockedUntil = loadBlockedUntil();
let nowPlaying = blockedUntil
  ? { status: 'limited', until: blockedUntil, at: Date.now() }
  : { status: refreshToken ? 'idle' : 'login', at: Date.now() };

const clock = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

// O bloqueio por excesso de consultas (HTTP 429) fica em disco para que reiniciar
// a bridge não volte a consultar antes da hora, o que pode aumentar a espera.
function loadBlockedUntil() {
  try {
    const until = Number(JSON.parse(fs.readFileSync(LIMIT_FILE, 'utf8'))?.until) || 0;
    return until > Date.now() ? until : 0;
  } catch {
    return 0;
  }
}

function saveBlockedUntil(until) {
  blockedUntil = until;
  try {
    if (!until) return fs.rmSync(LIMIT_FILE, { force: true });
    fs.mkdirSync(new URL('.', LIMIT_FILE), { recursive: true });
    fs.writeFileSync(LIMIT_FILE, JSON.stringify({ until }));
  } catch (error) {
    console.warn(`[Spotify] Não consegui salvar o limite de consultas: ${error.message}`);
  }
}

function loadRefreshToken() {
  try {
    return JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'))?.refresh || null;
  } catch {
    return null;
  }
}

function saveRefreshToken(token) {
  refreshToken = token;
  try {
    fs.mkdirSync(new URL('.', TOKEN_FILE), { recursive: true });
    fs.writeFileSync(TOKEN_FILE, JSON.stringify({ refresh: token }), { mode: 0o600 });
  } catch (error) {
    console.warn(`[Spotify] Não consegui salvar o login: ${error.message}`);
  }
}

const base64url = (buffer) => buffer.toString('base64url');

export function spotifyLoginUrl() {
  const verifier = base64url(crypto.randomBytes(48));
  const state = base64url(crypto.randomBytes(16));
  pendingLogin = { verifier, state, at: Date.now() };
  const params = new URLSearchParams({
    client_id: config.spotify.clientId,
    response_type: 'code',
    redirect_uri: config.spotify.redirectUri,
    scope: SCOPE,
    state,
    code_challenge_method: 'S256',
    code_challenge: base64url(crypto.createHash('sha256').update(verifier).digest()),
  });
  return `${AUTHORIZE_URL}?${params}`;
}

async function requestToken(params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.spotify.clientId, ...params }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error_description || data.error || `HTTP ${res.status}`);
  accessToken = data.access_token;
  accessExpiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000 - 60000;
  if (data.refresh_token) saveRefreshToken(data.refresh_token);
}

export async function finishSpotifyLogin(searchParams) {
  const login = pendingLogin;
  pendingLogin = null;
  if (searchParams.get('error')) throw new Error(`Spotify recusou: ${searchParams.get('error')}`);
  if (!login || Date.now() - login.at > PENDING_LOGIN_TTL_MS || searchParams.get('state') !== login.state) {
    throw new Error('Login expirado ou inválido. Abra o link de login de novo.');
  }
  await requestToken({
    grant_type: 'authorization_code',
    code: searchParams.get('code') || '',
    redirect_uri: config.spotify.redirectUri,
    code_verifier: login.verifier,
  });
  warnedLogin = false;
  console.log('[Spotify] Conta conectada.');
  schedulePoll(0);
}

async function ensureAccessToken() {
  if (accessToken && Date.now() < accessExpiresAt) return true;
  if (!refreshToken) return false;
  try {
    await requestToken({ grant_type: 'refresh_token', refresh_token: refreshToken });
    return true;
  } catch (error) {
    if (/invalid_grant|revoked/i.test(error.message)) {
      console.warn('[Spotify] O login expirou ou foi revogado. Conecte de novo.');
      refreshToken = null;
      try { fs.rmSync(TOKEN_FILE, { force: true }); } catch {}
    } else {
      console.warn(`[Spotify] Falha ao renovar o acesso: ${error.message}`);
    }
    return false;
  }
}

function pickCover(images) {
  const list = Array.isArray(images) ? images : [];
  return list.find((img) => (img.width || 0) >= 200 && (img.width || 0) <= 400)?.url || list[0]?.url || null;
}

function extractPlaylistId(contextUri) {
  if (!contextUri || typeof contextUri !== 'string') return null;
  const match = contextUri.match(/spotify:playlist:([a-zA-Z0-9]+)/);
  return match ? match[1] : null;
}

async function fetchPlaylistName(playlistId) {
  if (!playlistId) return null;
  try {
    const res = await fetch(`https://api.spotify.com/v1/playlists/${playlistId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.name || null;
  } catch {
    return null;
  }
}

function parsePlaying(data) {
  const item = data?.item;
  if (!item) return { status: 'idle' };
  const isEpisode = item.type === 'episode';
  return {
    status: data.is_playing ? 'playing' : 'paused',
    title: item.name || '',
    artist: isEpisode
      ? item.show?.name || ''
      : (item.artists || []).map((a) => a.name).filter(Boolean).join(', '),
    album: isEpisode ? '' : item.album?.name || '',
    cover: pickCover(isEpisode ? item.images || item.show?.images : item.album?.images),
    progressMs: Number(data.progress_ms) || 0,
    durationMs: Number(item.duration_ms) || 0,
    playlistId: extractPlaylistId(data.context?.uri) || null,
  };
}

async function poll() {
  let delay = config.spotify.intervalMs;
  try {
    const waitMs = blockedUntil - Date.now();
    if (waitMs > 0) {
      nowPlaying = { status: 'limited', until: blockedUntil, at: Date.now() };
      delay = Math.min(waitMs, MAX_TIMER_MS);
      return;
    }
    if (blockedUntil) saveBlockedUntil(0);
    if (!(await ensureAccessToken())) {
      nowPlaying = { status: 'login', at: Date.now() };
      if (!warnedLogin) {
        console.log(`[Spotify] Para conectar sua conta, abra no navegador: ${config.spotify.loginUrl}`);
        warnedLogin = true;
      }
      return;
    }
    const res = await fetch(PLAYING_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.status === 204) {
      nowPlaying = { status: 'idle', at: Date.now() };
    } else if (res.status === 401) {
      accessToken = null;
      delay = 0;
    } else if (res.status === 429) {
      const waitMs = Math.min(Math.max(delay, (Number(res.headers.get('retry-after')) || 30) * 1000), MAX_TIMER_MS);
      saveBlockedUntil(Date.now() + waitMs);
      nowPlaying = { status: 'limited', until: blockedUntil, at: Date.now() };
      delay = waitMs;
      console.warn(`[Spotify] Limite de requisições atingido. Esperando ${Math.round(waitMs / 1000)}s (até ${clock(blockedUntil)}).`);
    } else if (!res.ok) {
      console.warn(`[Spotify] Resposta inesperada: HTTP ${res.status}`);
    } else {
      const playing = { ...parsePlaying(await res.json()), at: Date.now() };
      
      // Busca o nome da playlist se houver um playlistId
      if (playing.playlistId && playing.status !== 'idle') {
        const playlistName = await fetchPlaylistName(playing.playlistId);
        if (playlistName) playing.playlist = playlistName;
      }
      
      nowPlaying = playing;
    }
  } catch (error) {
    console.warn(`[Spotify] Falha ao consultar a música atual: ${error.message}`);
  } finally {
    schedulePoll(delay);
  }
}

function schedulePoll(delay) {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, delay);
}

export function spotifyData() {
  const { at, ...rest } = nowPlaying;
  return { ...rest, ageMs: Date.now() - at };
}

export function startSpotify() {
  if (!config.spotify) return;
  if (blockedUntil) console.warn(`[Spotify] Limite de requisições ainda valendo. Volto a consultar às ${clock(blockedUntil)}.`);
  schedulePoll(0);
}

export function stopSpotify() {
  clearTimeout(pollTimer);
  pollTimer = null;
}
