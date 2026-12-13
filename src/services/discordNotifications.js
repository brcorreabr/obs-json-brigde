import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config/env.js';
import { parseRaidNotice, buildRaidMessage } from './discordRaid.js';
import { sendFromFirstAccount } from './autoChat.js';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const COCOON_COOLDOWN_MS = 60_000;
const sentRaidCodes = new Set();

let db = null;
let lastCocoonAt = 0;
let timer = null;
let lastId = 0;
let lastError = '';

function decodeXml(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, ent) => {
    if (ent[0] === '#') {
      const code = ent[1].toLowerCase() === 'x' ? parseInt(ent.slice(2), 16) : Number(ent.slice(1));
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[ent.toLowerCase()] ?? whole;
  });
}

function toastTexts(payload) {
  const xml = Buffer.from(payload).toString('utf8');
  return [...xml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)]
    .map((m) => decodeXml(m[1]).replace(/[⁦-⁩]/g, '').trim());
}

function writeLog(line) {
  const file = config.discordNotifications.logFile;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${line}\n`, 'utf8');
}

function handleRow(row) {
  const [title = '', ...rest] = toastTexts(row.p);
  const match = title.match(/^(.*?)\s*\(#([^,)]+)/);
  if (!match) return;
  const [, author, channel] = match;
  const channelLower = channel.toLowerCase();
  if (!config.discordNotifications.channels.some((name) => channelLower.includes(name))) return;

  const body = rest.join(' / ').replace(/\r?\n/g, ' / ');
  const when = new Date().toLocaleString('pt-BR');
  writeLog(`[${when}] #${channel.trim()} | ${author.trim()} | ${body}`);
  console.log(`[Discord Notificações] Capturada em #${channel.trim()} (${author.trim()})`);

  const raid = parseRaidNotice(rest.join('\n').replace(/[*~`|]/g, ''));
  if (raid) {
    const label = `raid $raid ${raid.code} (live ${raid.channel})`;
    if (sentRaidCodes.has(raid.code)) {
      writeLog(`[${when}]   ${label} detectada (já enviada ao chat, ignorada)`);
    } else {
      sentRaidCodes.add(raid.code);
      sendToChat(label, buildRaidMessage(raid, config.discordNotifications.raidMessage), when);
    }
  }

  if (isCocoonNotice(body)) {
    const now = Date.now();
    if (now - lastCocoonAt < COCOON_COOLDOWN_MS) {
      writeLog(`[${when}]   casulo detectado (aviso já enviado há pouco, ignorado)`);
    } else {
      lastCocoonAt = now;
      sendToChat('casulo', config.discordNotifications.cocoonMessage, when);
    }
  }
}

export function isCocoonNotice(text) {
  return /um\s+casulo\s+se\s+rompeu/i.test(text.replace(/[*_~`|]/g, ''));
}

async function sendToChat(label, text, when) {
  if (!config.autoChat || !config.twitchChat) {
    writeLog(`[${when}]   ${label} detectado(a) (chat automático não configurado, nada enviado)`);
    return;
  }
  try {
    const { login, channel } = await sendFromFirstAccount(text);
    writeLog(`[${when}]   ${label}: enviado ao chat #${channel} por ${login}: ${text}`);
    console.log(`[Discord Notificações] ${label}: ${login} avisou no chat #${channel}.`);
  } catch (error) {
    writeLog(`[${when}]   ${label}: falha ao enviar ao chat (${error.message})`);
    console.warn(`[Discord Notificações] Não foi possível enviar ${label} ao chat: ${error.message}`);
  }
}

function poll() {
  try {
    const rows = db.prepare(
      "select n.Id as id, n.Payload as p from Notification n join NotificationHandler h on h.RecordId = n.HandlerId"
      + " where n.Id > ? and h.PrimaryId like '%Discord%' order by n.Id",
    ).all(lastId);
    for (const row of rows) {
      lastId = Math.max(lastId, row.id);
      handleRow(row);
    }
    lastError = '';
  } catch (error) {
    if (error.message !== lastError) console.error(`[Discord Notificações] Falha ao ler notificações: ${error.message}`);
    lastError = error.message;
  }
}

export function startDiscordNotifications() {
  if (!config.discordNotifications) return;
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) {
    console.warn('[Discord Notificações] Só funciona no Windows; desativado.');
    return;
  }
  const dbPath = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Notifications', 'wpndatabase.db');
  if (!fs.existsSync(dbPath)) {
    console.warn('[Discord Notificações] Banco de notificações do Windows não encontrado; desativado.');
    return;
  }
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    lastId = db.prepare('select coalesce(max(Id), 0) as m from Notification').get().m;
  } catch (error) {
    console.error(`[Discord Notificações] Não foi possível abrir o banco de notificações: ${error.message}`);
    db = null;
    return;
  }
  timer = setInterval(poll, config.discordNotifications.intervalMs);
  console.log(`[Discord Notificações] Vigiando #${config.discordNotifications.channels.join(', #')}; log em ${config.discordNotifications.logFile}`);
}

export function stopDiscordNotifications() {
  clearInterval(timer);
  timer = null;
  try { db?.close(); } catch {}
  db = null;
}
