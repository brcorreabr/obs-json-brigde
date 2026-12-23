// Chat da live no admin: guarda as últimas mensagens do canal (lidas pelo leitor
// anônimo do twitchChat.js), envia mensagens pelas contas automáticas e faz a
// moderação (banir, suspender, apagar) pela API Helix, a pedido do supervisor via IPC.
// As mensagens das últimas CHAT_HISTORICO_HORAS ficam em data/chat-twitch.json e voltam
// quando a bridge reinicia; emotes da 7TV e do canal da Twitch são achados pelo nome.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { writeFile, rename, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config/env.js';
import { sendFromAccounts, getAccountAuth } from './autoChat.js';

// Com histórico, o limite é o tempo (CHAT_HISTORICO_HORAS) até este teto de mensagens.
const MAX_MESSAGES = 2000;
const MAX_MESSAGES_NO_HISTORY = 150;
const SAVE_DELAY_MS = 3000;
const HISTORY_FILE = process.env.CHAT_HISTORICO_ARQUIVO?.trim()
  || fileURLToPath(new URL('../../data/chat-twitch.json', import.meta.url));
const EMOTES_TTL_MS = 30 * 60000;
const EMOTES_RETRY_MS = 5 * 60000;
const TWITCH_EMOTE_CDN = 'https://static-cdn.jtvnw.net/emoticons/v2/';
const PUBLISH_DELAY_MS = 300;
const HELIX = 'https://api.twitch.tv/helix';
export const CHAT_ACCOUNTS = ['correabrunoo', 'botchedaro'];
export const MAX_TEXT = 500;
export const TIMEOUT_SECONDS = 60;
const MOD_ACTIONS = {
  ban: { scope: 'moderator:manage:banned_users', label: 'banir' },
  timeout: { scope: 'moderator:manage:banned_users', label: 'suspender' },
  delete: { scope: 'moderator:manage:chat_messages', label: 'apagar a mensagem' },
};
const KNOWN_BADGES = new Set(['broadcaster', 'moderator', 'vip', 'subscriber', 'founder', 'staff', 'partner', 'turbo', 'prime']);

const messages = [];
let publishTimer = null;
let saveTimer = null;
let saving = false;

const historyMs = () => config.chatPanel?.historyMs ?? 0;

function publish() {
  publishTimer = null;
  prune();
  if (process.send && process.connected) process.send({ type: 'chat', list: messages });
  scheduleSave();
}

/** Tira as mensagens mais velhas que a janela do histórico e acima do teto. */
function prune() {
  const keepMs = historyMs();
  const max = keepMs > 0 ? MAX_MESSAGES : MAX_MESSAGES_NO_HISTORY;
  let drop = messages.length > max ? messages.length - max : 0;
  if (keepMs > 0) {
    const oldest = Date.now() - keepMs;
    while (drop < messages.length && messages[drop].at < oldest) drop++;
  }
  if (drop) messages.splice(0, drop);
}

// ----- Histórico em disco -----

function scheduleSave() {
  if (historyMs() > 0 && historyLoaded && !saveTimer) saveTimer = setTimeout(saveHistory, SAVE_DELAY_MS);
}

async function saveHistory() {
  saveTimer = null;
  if (saving) { scheduleSave(); return; }
  saving = true;
  try {
    await mkdir(dirname(HISTORY_FILE), { recursive: true });
    const tmp = HISTORY_FILE + '.tmp';
    await writeFile(tmp, JSON.stringify(messages));
    await rename(tmp, HISTORY_FILE);
  } catch (error) {
    console.warn(`[Chat admin] Falha ao salvar o histórico do chat: ${error.message}`);
  } finally {
    saving = false;
  }
}

/** Grava o histórico já (no encerramento da bridge). */
export function flushChatHistory() {
  if (historyMs() <= 0 || !historyLoaded) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    prune();
    mkdirSync(dirname(HISTORY_FILE), { recursive: true });
    const tmp = HISTORY_FILE + '.tmp';
    writeFileSync(tmp, JSON.stringify(messages));
    renameSync(tmp, HISTORY_FILE);
  } catch (error) {
    console.warn(`[Chat admin] Falha ao salvar o histórico do chat: ${error.message}`);
  }
}

let historyLoaded = false;

/** Lê o histórico salvo e põe as mensagens ainda dentro da janela antes das novas. */
export function loadChatHistory() {
  if (historyLoaded) return;
  historyLoaded = true;
  if (historyMs() <= 0) return;
  let saved;
  try {
    saved = JSON.parse(readFileSync(HISTORY_FILE, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`[Chat admin] Histórico do chat ilegível, começando vazio: ${error.message}`);
    return;
  }
  if (!Array.isArray(saved)) return;
  const oldest = Date.now() - historyMs();
  const known = new Set(messages.map((m) => m.id).filter(Boolean));
  const old = saved.filter((m) => m && typeof m === 'object' && Number(m.at) >= oldest && typeof m.text === 'string' && !(m.id && known.has(m.id)));
  messages.unshift(...old);
  prune();
  if (old.length) console.log(`[Chat admin] ${old.length} mensagem(ns) do chat recuperada(s) do histórico.`);
}

// ----- Emotes da 7TV e do canal da Twitch -----

// roomId -> { map: Map(nome -> url), at, loading }
const roomEmotes = new Map();
const globalEmotes = { map: new Map(), at: 0, loading: null };

// A API da 7TV às vezes leva mais de 10 s para responder (a lista global tem ~115 KB): espera até 30 s.
const SEVENTV_TIMEOUT_MS = 30000;

async function getJson(url, headers = {}, timeoutMs = 10000) {
  const response = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeoutMs) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function sevenTvUrl(emote) {
  const host = emote?.data?.host?.url;
  if (typeof host === 'string' && /^(https:)?\/\/cdn\.7tv\.app\//.test(host)) return (host.startsWith('//') ? 'https:' : '') + host + '/1x.webp';
  return /^[\w-]+$/.test(emote?.id || '') ? `https://cdn.7tv.app/emote/${emote.id}/1x.webp` : '';
}

function addSevenTv(map, emotes) {
  for (const emote of Array.isArray(emotes) ? emotes : []) {
    const url = sevenTvUrl(emote);
    if (emote?.name && url) map.set(String(emote.name), url);
  }
}

async function loadGlobalEmotes() {
  const map = new Map();
  if (config.chatPanel?.emotes7tv !== false) addSevenTv(map, (await getJson('https://7tv.io/v3/emote-sets/global', {}, SEVENTV_TIMEOUT_MS))?.emotes);
  return map;
}

// Emotes do canal na Twitch (inscrito, seguidor, bits): pela Helix, com a 1ª conta que tiver token.
async function loadTwitchChannelEmotes(roomId, map) {
  let auth = null;
  for (const login of CHAT_ACCOUNTS) {
    try { auth = await getAccountAuth(login); break; } catch { }
  }
  if (!auth?.token || !auth.clientId) return;
  const data = await getJson(`https://api.twitch.tv/helix/chat/emotes?broadcaster_id=${encodeURIComponent(roomId)}`,
    { Authorization: `Bearer ${auth.token}`, 'Client-Id': auth.clientId });
  for (const emote of data?.data ?? []) {
    if (!emote?.name || !/^[\w-]+$/.test(emote.id || '')) continue;
    const kind = (emote.format || []).includes('animated') ? 'animated' : 'static';
    map.set(String(emote.name), `${TWITCH_EMOTE_CDN}${emote.id}/${kind}/dark/1.0`);
  }
}

async function loadRoomEmotes(roomId) {
  const map = new Map();
  const errors = [];
  if (config.chatPanel?.emotes7tv !== false) {
    try { addSevenTv(map, (await getJson(`https://7tv.io/v3/users/twitch/${encodeURIComponent(roomId)}`, {}, SEVENTV_TIMEOUT_MS))?.emote_set?.emotes); }
    catch (error) { errors.push(`7TV: ${error.message}`); }
  }
  try { await loadTwitchChannelEmotes(roomId, map); }
  catch (error) { errors.push(`Twitch: ${error.message}`); }
  if (errors.length) console.warn(`[Chat admin] Emotes do canal ${roomId} incompletos (${errors.join('; ')}).`);
  return { map, failed: errors.length > 0 };
}

/** Mapa nome -> url dos emotes da sala, ou null enquanto carrega (e dispara a carga). */
function emotesFor(roomId) {
  if (!roomId) return null;
  const now = Date.now();
  if (!globalEmotes.loading && now - globalEmotes.at > EMOTES_TTL_MS) {
    globalEmotes.loading = loadGlobalEmotes()
      .then((map) => { globalEmotes.map = map; globalEmotes.at = Date.now(); })
      .catch((error) => { globalEmotes.at = Date.now() - EMOTES_TTL_MS + EMOTES_RETRY_MS; console.warn(`[Chat admin] Emotes globais da 7TV indisponíveis: ${error.message}`); })
      .finally(() => { globalEmotes.loading = null; resolvePending(); });
  }
  let room = roomEmotes.get(roomId);
  if (!room) { room = { map: null, at: 0, loading: null }; roomEmotes.set(roomId, room); }
  if (!room.loading && now - room.at > EMOTES_TTL_MS) {
    room.loading = loadRoomEmotes(roomId)
      .then(({ map, failed }) => {
        room.map = map;
        room.at = failed ? Date.now() - EMOTES_TTL_MS + EMOTES_RETRY_MS : Date.now();
      })
      .finally(() => { room.loading = null; resolvePending(); });
  }
  if (!room.map || globalEmotes.loading) return null;
  return { get: (name) => room.map.get(name) ?? globalEmotes.map.get(name) };
}

/** Acha emotes de terceiros (e do canal) pelo nome, nas palavras sem emote da Twitch. */
function addNamedEmotes(m, emotes) {
  m.named = true;
  const chars = Array.from(m.text || '');
  const taken = (m.emotes || []).map((em) => [em.s, em.e]);
  const found = [];
  let start = 0;
  for (let i = 0; i <= chars.length; i++) {
    if (i < chars.length && chars[i] !== ' ') continue;
    if (i > start) {
      const url = emotes.get(chars.slice(start, i).join(''));
      const end = i - 1;
      if (url && !taken.some(([s, e]) => s <= end && e >= start)) found.push({ s: start, e: end, url });
    }
    start = i + 1;
  }
  if (found.length) m.emotes = [...(m.emotes || []), ...found].sort((a, b) => a.s - b.s).slice(0, 200);
}

// Mensagens que chegaram antes dos emotes carregarem.
function resolvePending() {
  let changed = false;
  for (const m of messages) {
    if (m.named || !m.text) continue;
    const emotes = emotesFor(m.roomId);
    if (!emotes) continue;
    addNamedEmotes(m, emotes);
    changed = true;
  }
  if (changed) schedulePublish();
}

function schedulePublish() {
  if (!publishTimer) publishTimer = setTimeout(publish, PUBLISH_DELAY_MS);
}

/** Guarda uma mensagem do chat (vinda de parsePrivmsg). */
export function recordChatMessage(msg) {
  let text = String(msg.text);
  // "/me texto" chega como \x01ACTION texto\x01.
  const action = /^\x01ACTION (.*)\x01?$/.exec(text);
  if (action) text = action[1].replace(/\x01$/, '');
  const badges = (msg.badges || []).filter((badge) => KNOWN_BADGES.has(badge));
  if (config.twitchChat && msg.nick === config.twitchChat.botName) badges.push('bot');
  messages.push({
    at: Date.now(),
    id: String(msg.id || ''),
    userId: String(msg.userId || ''),
    roomId: String(msg.roomId || ''),
    nick: msg.nick,
    name: msg.displayName || msg.nick,
    color: /^#[0-9a-f]{6}$/i.test(msg.color || '') ? msg.color : '',
    text,
    me: Boolean(action),
    badges,
    first: Boolean(msg.firstMsg),
    returning: Boolean(msg.returning),
    // As posições dos emotes contam o "\x01ACTION " que foi tirado do texto.
    emotes: (msg.emotes || []).filter((em) => /^[\w-]+$/.test(em.id)).slice(0, 100)
      .map((em) => (action ? { id: em.id, s: em.s - 8, e: em.e - 8 } : em)),
    notice: msg.notice ? {
      kind: String(msg.notice.kind || ''),
      title: String(msg.notice.title || ''),
      system: String(msg.notice.system || ''),
      reward: Number(msg.notice.reward) || 0,
    } : null,
    removed: '',
    named: false,
  });
  const last = messages[messages.length - 1];
  const emotes = last.text ? emotesFor(last.roomId) : null;
  if (emotes) addNamedEmotes(last, emotes);
  prune();
  schedulePublish();
}

/** Marca mensagens apagadas, banidas ou suspensas (vindo de parseClear). */
export function recordChatClear(clear) {
  let changed = false;
  for (const m of messages) {
    if (m.removed) continue;
    const hit = clear.kind === 'delete' ? m.id === clear.msgId
      : clear.kind === 'clear' ? true
      : m.nick === clear.login;
    if (!hit) continue;
    m.removed = clear.kind === 'timeout' ? `timeout:${clear.duration}` : clear.kind;
    changed = true;
  }
  if (changed) schedulePublish();
}

/** Valida e normaliza o pedido de envio; devolve { account, text } ou lança erro. */
export function normalizeChatSend(account, text) {
  const login = String(account ?? '').trim().toLowerCase();
  if (!CHAT_ACCOUNTS.includes(login)) throw new Error(`conta inválida (use ${CHAT_ACCOUNTS.join(' ou ')})`);
  // Uma linha só: quebras de linha virariam outro comando no IRC.
  const clean = String(text ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!clean) throw new Error('mensagem vazia');
  if (clean.length > MAX_TEXT) throw new Error(`mensagem longa demais (máx. ${MAX_TEXT} caracteres)`);
  return { account: login, text: clean };
}

async function helix(method, path, auth, body) {
  const response = await fetch(`${HELIX}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${auth.token}`,
      'Client-Id': auth.clientId,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  if (response.ok) return;
  let detail = '';
  try { detail = (await response.json())?.message ?? ''; } catch { }
  throw new Error(`a Twitch recusou (HTTP ${response.status}${detail ? `: ${detail}` : ''})`);
}

/** Bane, suspende (60 s) ou apaga a mensagem `id`, usando a conta `account` como moderadora. */
export async function moderate(account, action, id) {
  const login = String(account ?? '').trim().toLowerCase();
  if (!CHAT_ACCOUNTS.includes(login)) throw new Error(`conta inválida (use ${CHAT_ACCOUNTS.join(' ou ')})`);
  const spec = MOD_ACTIONS[action];
  if (!spec) throw new Error('ação de moderação inválida');
  const target = messages.find((m) => m.id && m.id === id);
  if (!target) throw new Error('mensagem não encontrada (pode ter saído da lista)');
  if (!target.roomId || (action !== 'delete' && !target.userId)) throw new Error('a mensagem veio sem os dados da Twitch');

  const auth = await getAccountAuth(login);
  if (!auth.scopes?.includes(spec.scope)) {
    throw new Error(`o token de ${auth.login} não tem o escopo ${spec.scope}; gere um token novo com moderator:manage:banned_users e moderator:manage:chat_messages`);
  }
  const query = `broadcaster_id=${encodeURIComponent(target.roomId)}&moderator_id=${encodeURIComponent(auth.userId)}`;
  if (action === 'delete') {
    await helix('DELETE', `/moderation/chat?${query}&message_id=${encodeURIComponent(target.id)}`, auth);
  } else {
    const data = { user_id: target.userId, ...(action === 'timeout' ? { duration: TIMEOUT_SECONDS } : {}) };
    await helix('POST', `/moderation/bans?${query}`, auth, { data });
  }
  return { login: auth.login, target: target.name, label: spec.label };
}

export function startChatPanel() {
  if (!process.send) return;
  loadChatHistory();
  publish();
  process.on('message', async (message) => {
    if (message?.type === 'chatSend') {
      const reply = (body) => process.connected && process.send({ type: 'chatSendResult', reqId: message.reqId, ...body });
      try {
        if (!config.twitchChat) throw new Error('o chat da Twitch não está configurado');
        const { account, text } = normalizeChatSend(message.account, message.text);
        const [result] = await sendFromAccounts([account], config.twitchChat.channel, text, 0);
        if (result.error) reply({ ok: false, error: `${result.login}: ${result.error}` });
        else {
          console.log(`[Chat admin] ${result.login} enviou "${text}" em #${config.twitchChat.channel}.`);
          reply({ ok: true, login: result.login });
        }
      } catch (error) {
        reply({ ok: false, error: error.message });
      }
    } else if (message?.type === 'chatMod') {
      const reply = (body) => process.connected && process.send({ type: 'chatModResult', reqId: message.reqId, ...body });
      try {
        const result = await moderate(message.account, message.action, message.id);
        console.log(`[Chat admin] ${result.login}: ${result.label} (${result.target}).`);
        reply({ ok: true, ...result });
      } catch (error) {
        console.warn(`[Chat admin] Moderação falhou: ${error.message}`);
        reply({ ok: false, error: error.message });
      }
    }
  });
}
