// Gera a lista de streamers (lives) que usam o RiftStream, a partir do ranking
// público de lives do site. Grava data/streamers-riftstream.csv (abre no Excel).
//
// Uso: npm run streamers:listar
//      npm run streamers:listar -- --online   (só quem está ao vivo agora)
//      npm run streamers:listar -- --sem-chat (pula a leitura do modo do chat, ~6 min)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com';
const PAGE_SIZE = 50; // máximo que a API aceita
const OUT = path.join(ROOT, 'data', 'streamers-riftstream.csv');
const onlineOnly = process.argv.includes('--online');
const skipChat = process.argv.includes('--sem-chat');

async function fetchPage(page) {
  const url = `${API}/api/ranking/runs?page=${page}&size=${PAGE_SIZE}${onlineOnly ? '&online=true' : ''}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
  return res.json();
}

// Modo do chat de cada canal: entra anonimamente (justinfan, só leitura, nada é
// enviado) no IRC da Twitch e lê o ROOMSTATE que a Twitch manda ao entrar.
// followers-only: -1 = desligado, 0 = qualquer seguidor, N = seguir há N minutos.
const JOIN_BATCH = 20; // limite da Twitch: 20 JOINs a cada 10 s
const JOIN_INTERVAL_MS = 10_500;

function fetchChatModes(logins) {
  return new Promise((resolve) => {
    const rooms = new Map();
    const ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
    let timer;
    const finish = () => { clearInterval(timer); try { ws.close(); } catch {} resolve(rooms); };

    ws.addEventListener('open', () => {
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws.send('NICK justinfan' + Math.floor(10000 + Math.random() * 80000));
      let next = 0;
      const joinBatch = () => {
        if (next >= logins.length) {
          clearInterval(timer);
          setTimeout(finish, 8000); // espera os últimos ROOMSTATE
          return;
        }
        const batch = logins.slice(next, next + JOIN_BATCH);
        next += batch.length;
        ws.send('JOIN ' + batch.map((l) => '#' + l).join(','));
        process.stdout.write(`\rLendo modo do chat: ${Math.min(next, logins.length)}/${logins.length} canais`);
      };
      joinBatch();
      timer = setInterval(joinBatch, JOIN_INTERVAL_MS);
    });

    ws.addEventListener('message', ({ data }) => {
      for (const line of String(data).split('\r\n')) {
        if (line.startsWith('PING')) { ws.send(line.replace('PING', 'PONG')); continue; }
        const match = line.match(/^@(\S+) :tmi\.twitch\.tv ROOMSTATE #(\S+)/);
        if (!match) continue;
        const tags = Object.fromEntries(match[1].split(';').map((t) => t.split('=')));
        // O primeiro ROOMSTATE traz todos os modos; os seguintes são só mudanças.
        if (!rooms.has(match[2]) && 'followers-only' in tags) {
          rooms.set(match[2], tags);
          ws.send('PART #' + match[2]);
        }
      }
    });

    ws.addEventListener('error', () => finish());
    ws.addEventListener('close', () => finish());
  }).then((rooms) => { process.stdout.write('\n'); return rooms; });
}

// Quem cada conta de TWITCH_AUTO_TOKENS segue (precisa do escopo user:read:follows).
// Usa o token renovado de data/auto-chat.json quando existe; não renova nada.
async function fetchFollowedByAccounts() {
  try { process.loadEnvFile(path.join(ROOT, '.env')); } catch {}
  const fromEnv = (process.env.TWITCH_AUTO_TOKENS || '').split(',').map((t) => t.trim().replace(/^oauth:/i, '')).filter(Boolean);
  let saved = [];
  try { saved = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'auto-chat.json'), 'utf8')).accounts || []; } catch {}

  const accounts = [];
  for (let i = 0; i < fromEnv.length; i++) {
    let info = null;
    let token = null;
    for (const candidate of [saved[i]?.access, fromEnv[i]].filter(Boolean)) {
      const res = await fetch('https://id.twitch.tv/oauth2/validate', { headers: { Authorization: `OAuth ${candidate}` } });
      if (res.ok) { info = await res.json(); token = candidate; break; }
    }
    if (!info) { console.warn(`Conta ${i + 1} de TWITCH_AUTO_TOKENS: token inválido, coluna ignorada.`); continue; }
    const login = info.login.toLowerCase();
    if (!info.scopes?.includes('user:read:follows')) {
      console.warn(`${login}: o token não tem o escopo user:read:follows, a coluna segue_${login} fica com "?".`);
      accounts.push({ login, follows: null });
      continue;
    }
    const follows = new Set();
    let cursor = '';
    do {
      const url = `https://api.twitch.tv/helix/channels/followed?user_id=${info.user_id}&first=100${cursor ? `&after=${cursor}` : ''}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, 'Client-Id': info.client_id } });
      if (!res.ok) throw new Error(`HTTP ${res.status} ao ler quem ${login} segue`);
      const body = await res.json();
      for (const item of body.data ?? []) follows.add(item.broadcaster_login.toLowerCase());
      cursor = body.pagination?.cursor ?? '';
    } while (cursor);
    console.log(`${login} segue ${follows.size} canal(is).`);
    accounts.push({ login, follows });
  }
  return accounts;
}

const describeFollowers = (value) => {
  if (value === undefined) return '?';
  const minutes = Number(value);
  if (minutes < 0) return 'não';
  if (minutes === 0) return 'sim (qualquer tempo)';
  if (minutes % 1440 === 0) return `sim (${minutes / 1440} dia(s))`;
  if (minutes % 60 === 0) return `sim (${minutes / 60} h)`;
  return `sim (${minutes} min)`;
};
const flag = (value) => (value === undefined ? '?' : value === '1' ? 'sim' : 'não');

const csvCell = (value) => {
  const text = String(value ?? '');
  return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

async function main() {
  const lives = [];
  for (let page = 1; ; page++) {
    const { items = [], total = 0 } = await fetchPage(page);
    lives.push(...items);
    if (!items.length || lives.length >= total) break;
  }

  // O ranking pode mudar entre páginas: tira repetidos pelo login.
  const seen = new Set();
  const unique = lives.filter((live) => !seen.has(live.login) && seen.add(live.login));

  const rooms = skipChat ? new Map() : await fetchChatModes(unique.map((l) => String(l.login).toLowerCase()));
  const mode = (login, key) => rooms.get(String(login).toLowerCase())?.[key];
  const followers = await fetchFollowedByAccounts();
  const followsCell = (account, login) => (account.follows ? (account.follows.has(String(login).toLowerCase()) ? 'sim' : 'não') : '?');

  const header = ['nome', 'login', 'twitch', 'online', 'jogando_agora', 'recorde_simultaneo', 'melhor_zona_onda', 'vitorias', 'derrotas', 'potencial',
    'so_seguidores', 'so_inscritos', 'so_emotes', 'modo_lento_s', ...followers.map((a) => `segue_${a.login}`)];
  const rows = unique.map((l) => [
    l.name, l.login, `https://twitch.tv/${l.login}`, l.online ? 'sim' : 'não', l.playersNow ?? 0,
    l.peakPlayers ?? 0, `${l.bestZone}-${l.bestWave}`, l.battleWins ?? 0, l.battleLosses ?? 0, l.potential ?? '',
    describeFollowers(mode(l.login, 'followers-only')), flag(mode(l.login, 'subs-only')),
    flag(mode(l.login, 'emote-only')), mode(l.login, 'slow') ?? '?',
    ...followers.map((a) => followsCell(a, l.login)),
  ]);

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  // BOM + ";" para o Excel em português abrir com acentos e colunas certas.
  fs.writeFileSync(OUT, '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n');

  const online = unique.filter((l) => l.online).length;
  console.log(`${unique.length} streamer(s) (${online} ao vivo agora) gravados em ${path.relative(ROOT, OUT)}`);
  if (!skipChat) {
    const followers = unique.filter((l) => Number(mode(l.login, 'followers-only') ?? -1) >= 0).length;
    console.log(`Chat só para seguidores: ${followers} | sem resposta do chat: ${unique.length - rooms.size}`);
  }
}

main().catch((error) => {
  console.error(`Falha ao gerar a lista: ${error.message}`);
  process.exit(1);
});
