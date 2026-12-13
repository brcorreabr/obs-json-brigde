import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { config } from '../config/env.js';

const IRC_URL = 'wss://irc-ws.chat.twitch.tv:443';
const VALIDATE_URL = 'https://id.twitch.tv/oauth2/validate';
const REFRESH_URL = 'https://twitchtokengenerator.com/api/v2/tokens/refresh';
const DATA_DIR = new URL('../../data/', import.meta.url);
const STATE_FILE = new URL('auto-chat.json', DATA_DIR);
const SEND_TIMEOUT_MS = 15000;

let timer = null;
let stopped = false;
let state = { lastSent: 0, accounts: [] };

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class InvalidTokenError extends Error {}

async function loadState() {
  try {
    const saved = JSON.parse(await readFile(STATE_FILE, 'utf8'));
    state = {
      lastSent: Number(saved.lastSent) || 0,
      accounts: Array.isArray(saved.accounts) ? saved.accounts : [],
    };
  } catch {
    state = { lastSent: 0, accounts: [] };
  }
}

async function saveState() {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(STATE_FILE, JSON.stringify(state));
}

function seedOf({ access, refresh }) {
  return createHash('sha256').update(`${access}|${refresh}`).digest('hex');
}

function currentTokens(index) {
  const fromEnv = config.autoChat.accounts[index];
  const seed = seedOf(fromEnv);
  const saved = state.accounts[index];
  if (saved?.seed === seed && (saved.access || saved.refresh)) {
    return { seed, access: saved.access || '', refresh: saved.refresh || '' };
  }
  return { seed, access: fromEnv.access, refresh: fromEnv.refresh };
}

async function validateToken(token) {
  const response = await fetch(VALIDATE_URL, {
    headers: { Authorization: `OAuth ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 401) throw new InvalidTokenError('token inválido ou expirado');
  if (!response.ok) throw new Error(`validação do token falhou (HTTP ${response.status})`);
  const { login, scopes = [] } = await response.json();
  if (!scopes.includes('chat:edit')) throw new Error(`o token de ${login} não tem o escopo chat:edit`);
  return login;
}

async function refreshTokens(refreshToken) {
  const response = await fetch(REFRESH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
    signal: AbortSignal.timeout(10000),
  });
  let data = null;
  try { data = await response.json(); } catch {  }
  const access = data?.access_token ?? data?.token;
  if (!response.ok || !access || data?.success === false) {
    throw new Error(`renovação do token falhou (HTTP ${response.status})`);
  }
  return { access, refresh: data.refresh_token ?? data.refresh ?? refreshToken };
}

async function ensureAccount(index) {
  const tokens = currentTokens(index);
  if (tokens.access) {
    try {
      return { token: tokens.access, login: await validateToken(tokens.access) };
    } catch (error) {
      if (!(error instanceof InvalidTokenError) || !tokens.refresh) throw error;
    }
  } else if (!tokens.refresh) {
    throw new Error('sem token');
  }

  const renewed = await refreshTokens(tokens.refresh);
  state.accounts[index] = { seed: tokens.seed, access: renewed.access, refresh: renewed.refresh };
  await saveState().catch((error) => console.warn(`[Auto Chat] Não foi possível gravar o token renovado: ${error.message}`));
  const login = await validateToken(renewed.access);
  console.log(`[Auto Chat] Token de ${login} renovado.`);
  return { token: renewed.access, login };
}

function sendWithAccount(token, login, channel, text) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(IRC_URL);
    let sent = false;
    let done = false;
    const finish = (error) => {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      try { ws.close(); } catch {  }
      if (error) reject(error); else resolve();
    };
    const timeout = setTimeout(() => finish(new Error('tempo esgotado ao enviar')), SEND_TIMEOUT_MS);

    ws.addEventListener('open', () => {
      ws.send(`PASS oauth:${token}`);
      ws.send(`NICK ${login}`);
      ws.send(`JOIN #${channel}`);
    });
    ws.addEventListener('message', (event) => {
      for (const line of String(event.data).split('\r\n')) {
        if (!line) continue;
        if (line.startsWith('PING')) ws.send(line.replace('PING', 'PONG'));
        else if (/NOTICE \* :Login authentication failed/i.test(line)) finish(new Error('login recusado pela Twitch'));
        else if (/ 366 /.test(line) && !sent) {
          sent = true;
          ws.send(`PRIVMSG #${channel} :${text}`);
          setTimeout(() => finish(), 1500);
        }
      }
    });
    ws.addEventListener('error', () => finish(new Error('falha na conexão com o chat')));
  });
}

async function sendRound() {
  const { accounts, message, staggerMs } = config.autoChat;
  const { channel } = config.twitchChat;
  for (let index = 0; index < accounts.length; index += 1) {
    if (stopped) return;
    if (index > 0) await wait(staggerMs);
    try {
      const { token, login } = await ensureAccount(index);
      await sendWithAccount(token, login, channel, message);
      console.log(`[Auto Chat] ${login} enviou "${message}" em #${channel}.`);
    } catch (error) {
      console.warn(`[Auto Chat] Conta ${index + 1}: não foi possível enviar (${error.message}).`);
    }
  }
}

function schedule(delayMs) {
  if (stopped) return;
  timer = setTimeout(async () => {
    timer = null;
    const now = Date.now();
    await sendRound();
    state.lastSent = now;
    await saveState().catch((error) => console.warn(`[Auto Chat] Não foi possível gravar o horário: ${error.message}`));
    schedule(config.autoChat.intervalMs);
  }, Math.max(0, delayMs));
}

export async function startAutoChat() {
  if (!config.autoChat || !config.twitchChat) return;
  stopped = false;
  await loadState();
  const { intervalMs, accounts, message } = config.autoChat;
  const delay = state.lastSent + intervalMs - Date.now();
  const minutes = Math.max(0, Math.round(delay / 60000));
  const renewable = accounts.filter((account) => account.refresh).length;
  console.log(`[Auto Chat] "${message}" por ${accounts.length} conta(s) a cada ${Math.round(intervalMs / 60000)} min (${renewable} com renovação automática); próximo envio em ${minutes} min.`);
  schedule(delay);
}

export async function sendFromFirstAccount(text) {
  const { channel } = config.twitchChat;
  if (!state.accounts.length) await loadState();
  const { token, login } = await ensureAccount(0);
  await sendWithAccount(token, login, channel, text);
  return { login, channel };
}

export function stopAutoChat() {
  stopped = true;
  clearTimeout(timer);
  timer = null;
}
