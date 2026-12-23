import http from 'node:http';
import fs from 'node:fs';
import { config, maskUrl } from '../config/env.js';
import { TOP10_HTML } from './top10Page.js';
import { CHARACTER_HTML } from './characterPage.js';
import { FORGE_HTML, DROP_HTML } from './forgePage.js';
import { LIVE_TOTALS_HTML } from './liveTotalsPage.js';
import { DUEL_HTML } from './duelPage.js';
import { TOP_FORGES_HTML, TOP_DROPS_HTML } from './topForgesPage.js';
import { SPOTIFY_HTML } from './spotifyPage.js';
import { RUNS_HTML } from './runsPage.js';
import { ZONE_INFO_HTML } from './zonePage.js';
import { EVENTS, eventKey, zoneName } from '../config/zones.js';
import { trackRunReport, trackRunState, runsData, seedRunsIfEmpty } from './runTracker.js';
import { spotifyData, spotifyLoginUrl, finishSpotifyLogin } from './spotifyService.js';
import { fetchRiftProfile, errorDetail } from './jsonService.js';
import { abbreviateNumber } from '../utils/format.js';
import { getPlayer, savePlayer, listPlayers } from './playerStore.js';
import { createCaverna, dropToCaverna } from './cavernaEvents.js';

const API_PREFIX = '/__api';
const TOP10_PATH = '/__bridge/top10';
const CHARACTER_PATH = '/__bridge/personagem';
const FORGE_PATH = '/__bridge/forja';
const LIVE_TOTALS_PATH = '/__bridge/forjas-live';
const DUEL_PATH = '/__bridge/duelo';
const DROP_PATH = '/__bridge/drops';
const TOP_FORGES_PATH = '/__bridge/top-forjas';
const TOP_DROPS_PATH = '/__bridge/top-drops';
const SPOTIFY_PATH = '/__bridge/spotify';
const RUNS_PATH = '/__bridge/runs';
const ZONE_INFO_PATH = '/__bridge/zona';
const FORGE_HISTORY = config.tuning.forge.history;
const FORWARD_REQUEST_HEADERS = ['accept', 'content-type', 'authorization', 'x-overlay-key', 'x-overlay-session'];
const STATE_PATH = /^\/api\/overlay\/([^/]+)\/state$/;
const REPORT_PATH = /^\/api\/overlay\/([^/]+)\/report$/;
const UPSTREAM_TIMEOUT_MS = 15000;

let latest = null;
// Caverna (overlay do editor-de-video): recebe drops, forjas, eventos especiais e raids por WebSocket.
const caverna = config.caverna ? createCaverna({ ...config.caverna, eventKey }) : null;
export function cavernaEmit(msg, origem) {
  caverna?.emit(msg, origem);
}
// Último relatório de onda do overlay: quantos heróis lutaram e quantos caíram.
let lastWaveReport = null;
const WAVE_REPORT_MAX_AGE_MS = 10 * 60_000;

let bridgeCharacter = null;
export function setBridgeCharacter(data) {
  bridgeCharacter = data;
}

const FORGES_FILE = new URL('../../data/ultimas-forjas.json', import.meta.url);
const LEGACY_LAST_FORGE_FILE = new URL('../../data/ultima-forja.json', import.meta.url);
const forgeBoot = Date.now();
let forgeEvents = loadForges();
let forgeNextId = forgeEvents.reduce((max, evt) => Math.max(max, evt.id || 0), 0) + 1;

function loadForges() {
  try {
    const list = JSON.parse(fs.readFileSync(FORGES_FILE, 'utf8'));
    if (Array.isArray(list)) return list.filter((evt) => evt && evt.item).slice(-FORGE_HISTORY);
  } catch {}
  try {
    const evt = JSON.parse(fs.readFileSync(LEGACY_LAST_FORGE_FILE, 'utf8'));
    return evt && evt.item ? [{ ...evt, id: 1 }] : [];
  } catch {
    return [];
  }
}

function characterData() {
  if (!bridgeCharacter) return {};
  const forge = getPlayer(bridgeCharacter.login)?.forge;
  return forge ? { ...bridgeCharacter, forge } : bridgeCharacter;
}

export function pushForgeEvent(evt) {
  const entry = { ...evt, id: forgeNextId++, at: Date.now() };
  forgeEvents = [...forgeEvents, entry].slice(-FORGE_HISTORY);
  try {
    fs.mkdirSync(new URL('.', FORGES_FILE), { recursive: true });
    fs.writeFileSync(FORGES_FILE, JSON.stringify(forgeEvents));
  } catch (error) {
    console.warn(`[Forja] Não consegui salvar as últimas forjas: ${error.message}`);
  }
  if (entry.player) {
    const { item, rarity, inputs, count, at } = entry;
    savePlayer(entry.player, { forge: { item, rarity, inputs, count, at } });
  }
  appendAllForges([entry]);
  addLiveForge(entry);
  caverna?.emit(dropToCaverna(entry, 'forja'));
}

const DATA_DIR = new URL('../../data/', import.meta.url);
const OLD_ALL_FORGES_FILE = new URL('forjas-todas.jsonl', DATA_DIR);

function forgeDay(at) {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function appendAllForges(entries) {
  if (!entries.length) return;
  const byDay = new Map();
  for (const e of entries) {
    const day = forgeDay(e.at || Date.now());
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(e);
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    for (const [day, list] of byDay) {
      fs.appendFileSync(new URL(`forjas-${day}.jsonl`, DATA_DIR), list.map((e) => `${JSON.stringify(e)}\n`).join(''));
    }
  } catch (error) {
    console.warn(`[Forja] Não consegui salvar no histórico do dia: ${error.message}`);
  }
}

const DROPS_FILE = new URL('../../data/ultimos-drops.json', import.meta.url);
let dropEvents = loadDrops();
let dropNextId = dropEvents.reduce((max, evt) => Math.max(max, evt.id || 0), 0) + 1;

function loadDrops() {
  try {
    const list = JSON.parse(fs.readFileSync(DROPS_FILE, 'utf8'));
    if (Array.isArray(list)) return list.filter((evt) => evt && evt.item).slice(-FORGE_HISTORY);
  } catch {}
  return [];
}

export function pushDropEvent(evt) {
  const entry = { ...evt, id: dropNextId++, at: Date.now() };
  dropEvents = [...dropEvents, entry].slice(-FORGE_HISTORY);
  try {
    fs.mkdirSync(new URL('.', DROPS_FILE), { recursive: true });
    fs.writeFileSync(DROPS_FILE, JSON.stringify(dropEvents));
  } catch (error) {
    console.warn(`[Drop] Não consegui salvar os últimos drops: ${error.message}`);
  }
  appendDayDrops([entry]);
  addLiveDrop(entry);
  caverna?.emit(dropToCaverna(entry, 'drop'));
}

function appendDayDrops(entries) {
  if (!entries.length) return;
  const byDay = new Map();
  for (const e of entries) {
    const day = forgeDay(e.at || Date.now());
    byDay.set(day, [...(byDay.get(day) || []), e]);
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    for (const [day, list] of byDay) {
      fs.appendFileSync(new URL(`drops-${day}.jsonl`, DATA_DIR), list.map((e) => `${JSON.stringify(e)}\n`).join(''));
    }
  } catch (error) {
    console.warn(`[Drop] Não consegui salvar no histórico do dia: ${error.message}`);
  }
}

try {
  if (!fs.readdirSync(DATA_DIR).some((f) => /^drops-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f))) {
    appendDayDrops(dropEvents.filter((e) => e.at));
  }
} catch {}

const LIVE_FILE = new URL('../../data/forjas-live.json', import.meta.url);
const LIVE_GAP_MS = config.tuning.liveGapMs;
const RARITY_ORDER = ['comum', 'incomum', 'raro', 'epico', 'lendario', 'evento', 'imortal', 'arcano', 'celestial'];
const rarityKey = (rarity) => String(rarity || '').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
const rarityRank = (rarity) => RARITY_ORDER.indexOf(rarityKey(rarity));
let liveForges = loadLiveForges();

function loadLiveForges() {
  try {
    const data = JSON.parse(fs.readFileSync(LIVE_FILE, 'utf8'));
    if (Array.isArray(data?.forges)) return data;
  } catch {}
  const forges = forgeEvents.filter((evt) => evt.at && Date.now() - evt.at < LIVE_GAP_MS);
  return { startedAt: forges[0]?.at ?? Date.now(), forges };
}

if (fs.existsSync(OLD_ALL_FORGES_FILE)) {
  try {
    const old = fs.readFileSync(OLD_ALL_FORGES_FILE, 'utf8').split(/\r?\n/).filter(Boolean)
      .map((line) => { try { return JSON.parse(line); } catch { return null; } })
      .filter((e) => e?.at);
    appendAllForges(old);
    fs.renameSync(OLD_ALL_FORGES_FILE, new URL('forjas-todas.jsonl.migrado', DATA_DIR));
    console.log(`[Forja] Histórico antigo dividido por dia: ${old.length} forja(s).`);
  } catch (error) {
    console.warn(`[Forja] Não consegui migrar forjas-todas.jsonl: ${error.message}`);
  }
}

function addLiveForge(entry) {
  const last = liveForges.forges.at(-1);
  if (!last || entry.at - last.at > LIVE_GAP_MS) liveForges = { startedAt: entry.at, forges: [] };
  liveForges.forges.push(entry);
  try {
    fs.writeFileSync(LIVE_FILE, JSON.stringify(liveForges));
  } catch (error) {
    console.warn(`[Forja] Não consegui salvar os totais da live: ${error.message}`);
  }
}

function liveTotalsData() {
  const { startedAt, forges } = liveForges;
  const byRarity = new Map();
  const byPlayer = new Map();
  let best = null;
  for (const forge of forges) {
    byRarity.set(forge.rarity, (byRarity.get(forge.rarity) || 0) + 1);
    const login = String(forge.player || '').toLowerCase();
    const current = byPlayer.get(login) || { player: forge.player, count: 0 };
    byPlayer.set(login, { player: forge.player, count: current.count + 1 });
    if (!best || rarityRank(forge.rarity) >= rarityRank(best.rarity)) best = forge;
  }
  return {
    startedAt,
    total: forges.length,
    byRarity: [...byRarity].map(([rarity, count]) => ({ rarity, count }))
      .sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity)),
    top: [...byPlayer.values()].sort((a, b) => b.count - a.count).slice(0, 3),
    best,
  };
}

let liveDrops = loadLiveDrops();

function loadLiveDrops() {
  const now = Date.now();
  const list = [];
  for (const day of new Set([forgeDay(now - 24 * 60 * 60 * 1000), forgeDay(now)])) {
    try {
      fs.readFileSync(new URL(`drops-${day}.jsonl`, DATA_DIR), 'utf8').split(/\r?\n/).filter(Boolean)
        .forEach((line) => { try { const e = JSON.parse(line); if (e?.at) list.push(e); } catch {} });
    } catch {}
  }
  list.sort((a, b) => a.at - b.at);
  if (!list.length || now - list.at(-1).at > LIVE_GAP_MS) return { startedAt: now, drops: [] };
  let start = list.length - 1;
  while (start > 0 && list[start].at - list[start - 1].at <= LIVE_GAP_MS) start -= 1;
  const drops = list.slice(start);
  return { startedAt: drops[0].at, drops };
}

function addLiveDrop(entry) {
  const last = liveDrops.drops.at(-1);
  if (!last || entry.at - last.at > LIVE_GAP_MS) liveDrops = { startedAt: entry.at, drops: [] };
  liveDrops.drops.push(entry);
}

function topByPlayer(entries) {
  const byPlayer = new Map();
  for (const forge of entries) {
    const login = String(forge.player || '').toLowerCase();
    if (!login) continue;
    const cur = byPlayer.get(login) || { player: forge.player, count: 0, best: null };
    cur.count += 1;
    if (!cur.best || rarityRank(forge.rarity) >= rarityRank(cur.best.rarity)) {
      cur.best = { item: forge.item, rarity: forge.rarity };
    }
    byPlayer.set(login, cur);
  }
  return [...byPlayer.values()]
    .sort((a, b) => b.count - a.count || rarityRank(b.best?.rarity) - rarityRank(a.best?.rarity))
    .slice(0, 50);
}

function topForgesData() {
  return { startedAt: liveForges.startedAt, total: liveForges.forges.length, players: topByPlayer(liveForges.forges) };
}

function topDropsData() {
  const normal = liveDrops.drops.filter((d) => !d.raid);
  const raid = liveDrops.drops.filter((d) => d.raid);
  return {
    startedAt: liveDrops.startedAt,
    total: normal.length,
    players: topByPlayer(normal),
    raid: { total: raid.length, players: topByPlayer(raid) },
  };
}

const forgeTotals = () => {
  const { total, byRarity } = liveTotalsData();
  return { total, byRarity };
};

let bridgeDuel = null;
export function setBridgeDuel(data) {
  bridgeDuel = data;
}

export function getLatestRiftState() {
  return latest;
}

const FC_TTL_MS = 60000;
const fcCache = new Map();
let fcRefreshing = false;

async function refreshFc(names) {
  if (fcRefreshing) return;
  fcRefreshing = true;
  try {
    for (const name of names) {
      const login = name.toLowerCase();
      const cached = fcCache.get(login);
      if (cached && Date.now() - cached.at < FC_TTL_MS) continue;
      const profile = await fetchRiftProfile(login);
      fcCache.set(login, { power: profile?.power ?? cached?.power ?? null, at: Date.now() });
    }
  } finally {
    fcRefreshing = false;
  }
}

const CLASS_ALIASES = { guerreiro: 'warrior', arqueiro: 'archer', clerigo: 'cleric' };
const normalizeCls = (cls) => {
  const key = String(cls || '').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
  return CLASS_ALIASES[key] || key || null;
};

function topDuels() {
  const liveCls = new Map((Array.isArray(latest?.state?.players) ? latest.state.players : [])
    .filter((p) => p?.name && p.cls).map((p) => [String(p.name).toLowerCase(), p.cls]));
  return listPlayers()
    .filter((p) => p?.duels && (p.duels.wins || p.duels.losses))
    .map((p) => ({
      name: p.name || p._id,
      cls: normalizeCls(p.cls ?? liveCls.get(String(p.name || p._id).toLowerCase())),
      wins: p.duels.wins || 0,
      losses: p.duels.losses || 0,
      streak: p.duels.streak || 0,
      best: p.duels.best || 0,
    }))
    .sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.name.localeCompare(b.name))
    .slice(0, 6);
}

function top10Data() {
  const forges = forgeTotals();
  const duels = topDuels();
  if (!latest) return { status: 'waiting', players: [], forges, duels };
  const age = Date.now() - latest.at;
  if (age > config.riftProxy.staleAfterMs || !latest.state.live) return { status: 'offline', players: [], forges, duels };
  const rawFc = (p) => Number(p.power ?? fcCache.get(String(p.name).toLowerCase())?.power) || 0;
  const players = (Array.isArray(latest.state.players) ? latest.state.players : [])
    .filter((p) => p?.name)
    .sort((a, b) => rawFc(b) - rawFc(a) || (Number(b.level) || 0) - (Number(a.level) || 0))
    .map((p) => {
      const left = Math.max(0, Number(p.reviveIn) || 0) - age / 1000;
      return {
        name: String(p.name),
        cls: p.cls ?? null,
        level: p.level ?? null,
        fc: abbreviateNumber(p.power ?? fcCache.get(String(p.name).toLowerCase())?.power),
        reviveIn: left > 0 ? Math.ceil(left * 10) / 10 : 0,
        reviveTotal: Number(p.reviveTotal) || 0,
      };
    });
  refreshFc(players.map((p) => p.name)).catch(() => {});
  return { status: 'live', players, forges, duels };
}

const MAX_BODY_BYTES = 1024 * 1024;
const OVERLAY_POST_PATH = /^\/api\/overlay\/[^/]+\/(session|commands|presence|contribution|battle|raid|raid-arrived|report)$/;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'Payload Too Large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(chunks.length ? Buffer.concat(chunks) : undefined));
    req.on('error', reject);
  });
}

function isApiMethodAllowed(method, path) {
  if (method === 'GET' || method === 'HEAD') return true;
  return method === 'POST' && OVERLAY_POST_PATH.test(path);
}

function send(res, status, contentType, body) {
  const headers = { 'Cache-Control': 'no-store' };
  if (contentType) headers['Content-Type'] = contentType;
  res.writeHead(status, headers);
  res.end(body);
}

const isOwnChannel = (segment) => decodeURIComponent(segment).toLowerCase() === config.riftstream.channel.toLowerCase();

function rememberWaveReport(report) {
  const zone = Math.trunc(Number(report?.zone));
  const wave = Math.trunc(Number(report?.wave));
  if (!Number.isFinite(zone) || !Number.isFinite(wave)) return;
  // No relatório do jogo, characterIds (heroIds no jogo) já são só os heróis VIVOS que lutaram a
  // onda; os mortos vêm à parte em deadIds. Então os vivos são characterIds, sem descontar nada.
  const alive = Array.isArray(report.characterIds) ? new Set(report.characterIds).size : null;
  lastWaveReport = { zone, wave, cleared: report.cleared !== false, at: Date.now(), alive };
}

function zoneInfoData() {
  if (!latest) return { status: 'waiting' };
  const { state, at } = latest;
  if (Date.now() - at > config.riftProxy.staleAfterMs || !state.live) return { status: 'offline' };
  const zone = Math.trunc(Number(state.channel?.zone)) || null;
  const wave = Math.trunc(Number(state.channel?.wave)) || null;
  const report = lastWaveReport && Date.now() - lastWaveReport.at < WAVE_REPORT_MAX_AGE_MS ? lastWaveReport : null;
  const key = eventKey(state.event);
  const known = key ? EVENTS[key] : null;
  const event = state.raid
    ? { key: 'raid', text: 'RAID', sub: 'Todos contra o chefe da raid!', color: '#ff6a5a' }
    : key ? { key, text: known?.text ?? key.toUpperCase(), sub: known?.sub ?? '', color: known?.color ?? '#ffd84a' } : null;
  return {
    status: 'live', zone, wave, zoneName: zoneName(zone), event,
    cleared: Boolean(report && report.zone === zone && report.wave === wave && report.cleared),
    alive: report?.alive ?? null,
  };
}

function captureReport(path, method, status, body) {
  const match = path.match(REPORT_PATH);
  if (method !== 'POST' || status >= 400 || !match || !body || !isOwnChannel(match[1])) return;
  try {
    const report = JSON.parse(body.toString('utf8'));
    trackRunReport(report);
    rememberWaveReport(report);
  } catch {
  }
}

function captureState(path, method, status, buffer) {
  const match = path.match(STATE_PATH);
  if (method !== 'GET' || status !== 200 || !match) return;
  if (!isOwnChannel(match[1])) return;
  try {
    const state = JSON.parse(buffer.toString('utf8'));
    if (state && typeof state === 'object') {
      latest = { state, at: Date.now() };
      trackRunState(state, latest.at);
      caverna?.onState(state);
    }
  } catch {
  }
}

async function proxyApi(req, res, url) {
  const path = url.pathname.slice(API_PREFIX.length) || '/';
  if (!isApiMethodAllowed(req.method, path)) return send(res, 405, 'text/plain', 'Method Not Allowed');
  const headers = {};
  for (const name of FORWARD_REQUEST_HEADERS) {
    if (req.headers[name]) headers[name] = req.headers[name];
  }
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const body = hasBody ? await readBody(req) : undefined;
  const upstream = await fetch(`${config.riftProxy.apiUrl}${path}${url.search}`, {
    method: req.method,
    headers,
    body,
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  const buffer = Buffer.from(await upstream.arrayBuffer());
  captureState(path, req.method, upstream.status, buffer);
  captureReport(path, req.method, upstream.status, body);
  send(res, upstream.status, upstream.headers.get('content-type'), buffer);
}

const SPRITE_BUILDER_RE = /function ([\w$]+)\([\w$]+,[\w$]+=\{\}\)\{const [\w$]+=`h\|/;
const LOOK_MAPPER_RE = /function ([\w$]+)\([\w$]+\)\{if\(![\w$]+\)return;const [\w$]+=\{\};[\w$]+\.weaponSkill/;

function exposeSpriteBuilder(code) {
  const builder = code.match(SPRITE_BUILDER_RE)?.[1];
  if (!builder) return code;
  const mapper = code.match(LOOK_MAPPER_RE)?.[1];
  return `${code}\n;try{window.__riftSprites=${builder};${mapper ? `window.__riftLook=${mapper};` : ''}}catch(e){}\n`;
}

async function proxySite(req, res, url) {
  if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, 'text/plain', 'Method Not Allowed');
  const upstream = await fetch(`${config.riftProxy.siteUrl}${url.pathname}${url.search}`, {
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  const contentType = upstream.headers.get('content-type') ?? '';
  let body = Buffer.from(await upstream.arrayBuffer());
  if (/javascript/.test(contentType) || url.pathname.endsWith('.js')) {
    const apiLiteral = JSON.stringify(config.riftProxy.apiUrl);
    body = Buffer.from(exposeSpriteBuilder(body.toString('utf8').split(apiLiteral).join(`(location.origin+"${API_PREFIX}")`)));
  }
  send(res, upstream.status, contentType, req.method === 'HEAD' ? undefined : body);
}

const isLoopbackAddress = (address = '') => /^(127\.|::1$|::ffff:127\.)/.test(address);

function spotifyMessage(text) {
  const safe = text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `<!DOCTYPE html><html lang="pt-BR"><meta charset="utf-8"><title>Spotify</title><body style="font-family:sans-serif;padding:40px"><p>${safe}</p></body></html>`;
}

async function handleSpotify(req, res, url) {
  if (url.pathname === SPOTIFY_PATH) return send(res, 200, 'text/html; charset=utf-8', SPOTIFY_HTML);
  if (url.pathname === `${SPOTIFY_PATH}.json`) {
    return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(spotifyData()));
  }
  const isLogin = url.pathname === `${SPOTIFY_PATH}/login`;
  const isCallback = url.pathname === `${SPOTIFY_PATH}/callback`;
  if (!isLogin && !isCallback) return send(res, 404, 'text/plain', 'Not Found');
  if (!isLoopbackAddress(req.socket.remoteAddress)) return send(res, 403, 'text/plain', 'Forbidden');
  if (isLogin) {
    res.writeHead(302, { Location: spotifyLoginUrl(), 'Cache-Control': 'no-store' });
    return res.end();
  }
  try {
    await finishSpotifyLogin(url.searchParams);
    send(res, 200, 'text/html; charset=utf-8', spotifyMessage('Spotify conectado. Pode fechar esta aba.'));
  } catch (error) {
    send(res, 400, 'text/html; charset=utf-8', spotifyMessage(`Não deu certo: ${error.message}`));
  }
}

export function startRiftProxy() {
  const { host, port, allowedHosts, publicHost, isLoopback } = config.riftProxy;
  const server = http.createServer(async (req, res) => {
    const hostHeader = String(req.headers.host ?? '').toLowerCase();
    if (!allowedHosts.has(hostHeader)) return send(res, 403, 'text/plain', 'Forbidden');
    const url = new URL(req.url, `http://${hostHeader}`);
    try {
      if (caverna?.handle(req, res, url)) return;
      if (url.pathname === TOP10_PATH) {
        send(res, 200, 'text/html; charset=utf-8', TOP10_HTML);
      } else if (url.pathname === `${TOP10_PATH}.json`) {
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(top10Data()));
      } else if (url.pathname === CHARACTER_PATH) {
        send(res, 200, 'text/html; charset=utf-8', CHARACTER_HTML);
      } else if (url.pathname === `${CHARACTER_PATH}.json`) {
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(characterData()));
      } else if (url.pathname === FORGE_PATH) {
        send(res, 200, 'text/html; charset=utf-8', FORGE_HTML);
      } else if (url.pathname === `${FORGE_PATH}.json`) {
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ boot: forgeBoot, events: forgeEvents }));
      } else if (url.pathname === LIVE_TOTALS_PATH) {
        send(res, 200, 'text/html; charset=utf-8', LIVE_TOTALS_HTML);
      } else if (url.pathname === `${LIVE_TOTALS_PATH}.json`) {
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(liveTotalsData()));
      } else if (url.pathname === DUEL_PATH) {
        send(res, 200, 'text/html; charset=utf-8', DUEL_HTML);
      } else if (url.pathname === `${DUEL_PATH}.json`) {
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(bridgeDuel || {}));
      } else if (url.pathname === TOP_FORGES_PATH) {
        send(res, 200, 'text/html; charset=utf-8', TOP_FORGES_HTML);
      } else if (url.pathname === `${TOP_FORGES_PATH}.json`) {
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(topForgesData()));
      } else if (url.pathname === TOP_DROPS_PATH) {
        send(res, 200, 'text/html; charset=utf-8', TOP_DROPS_HTML);
      } else if (url.pathname === `${TOP_DROPS_PATH}.json`) {
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(topDropsData()));
      } else if (url.pathname === DROP_PATH) {
        send(res, 200, 'text/html; charset=utf-8', DROP_HTML);
      } else if (url.pathname === `${DROP_PATH}.json`) {
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ boot: forgeBoot, events: dropEvents }));
      } else if (url.pathname === ZONE_INFO_PATH) {
        send(res, 200, 'text/html; charset=utf-8', ZONE_INFO_HTML);
      } else if (url.pathname === `${ZONE_INFO_PATH}.json`) {
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(zoneInfoData()));
      } else if (url.pathname === RUNS_PATH) {
        send(res, 200, 'text/html; charset=utf-8', RUNS_HTML);
      } else if (url.pathname === `${RUNS_PATH}.json`) {
        seedRunsIfEmpty(config.riftProxy.apiUrl, config.riftstream.channel);
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(runsData()));
      } else if (url.pathname.startsWith(SPOTIFY_PATH) && config.spotify) {
        await handleSpotify(req, res, url);
      } else if (url.pathname === API_PREFIX ||url.pathname.startsWith(`${API_PREFIX}/`)) {
        await proxyApi(req, res, url);
      } else {
        await proxySite(req, res, url);
      }
    } catch (error) {
      if (error instanceof HttpError) {
        if (!res.headersSent) send(res, error.status, 'text/plain', error.message);
        return;
      }
      console.error(`[Proxy] Falha em ${req.method} ${maskUrl(url.toString())}: ${errorDetail(error)}`);
      if (!res.headersSent) send(res, 502, 'text/plain', 'Bad Gateway');
      else res.end();
    }
  });

  if (caverna) {
    server.on('upgrade', (req, socket) => {
      const hostHeader = String(req.headers.host ?? '').toLowerCase();
      const path = new URL(req.url, 'http://x').pathname;
      const fonte = allowedHosts.has(hostHeader) ? caverna.isWsPath(path) : null;
      if (!fonte) { socket.destroy(); return; }
      caverna.upgrade(req, socket, fonte);
    });
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const { channel } = config.riftstream;
      seedRunsIfEmpty(config.riftProxy.apiUrl, channel);
      if (!isLoopback) {
        console.warn(`[Proxy] Escutando em ${host}:${port} (fora do loopback): outras máquinas da rede alcançam esta porta.`
          + ' Só são atendidos os Hosts permitidos (loopback + RIFTSTREAM_PROXY_ALLOWED_HOSTS).');
      }
      console.log(`[Proxy] Escutando em ${host}:${port}. Overlay local: ${maskUrl(config.obs.riftSource?.url || `http://${publicHost}:${port}/overlay/${encodeURIComponent(channel)}${config.riftstream.search}`)}`);
      resolve(server);
    });
  });
}
