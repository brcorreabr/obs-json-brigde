import { config } from '../config/env.js';
import { sendFromFirstAccount } from './autoChat.js';

const GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json';
const INTENTS = (1 << 0) | (1 << 9) | (1 << 15);
const FATAL_CLOSE = {
  4004: 'token do bot inválido (DISCORD_BOT_TOKEN)',
  4013: 'intents inválidas',
  4014: 'ative "Message Content Intent" na aba Bot do Discord Developer Portal',
};

let ws = null;
let heartbeatTimer = null;
let reconnectTimer = null;
let seq = null;
let acked = true;
let stopped = false;
const pending = new Set();
const sentCodes = new Set();

export function messageText(msg) {
  const parts = [msg.content || ''];
  for (const embed of msg.embeds || []) {
    parts.push(embed.title, embed.description, embed.author?.name, embed.footer?.text);
    for (const field of embed.fields || []) parts.push(field.name, field.value);
  }
  return parts.filter(Boolean).join('\n').replace(/\\(.)/g, '$1').replace(/[*`~|[\]]/g, '');
}

export function parseRaidNotice(text) {
  const code = text.match(/\$raid\s+(\d+)/i)?.[1];
  const channel = text.match(/na live de\s+@?([A-Za-z0-9_]{3,25})/i)?.[1];
  return code && channel ? { code, channel: channel.toLowerCase() } : null;
}

export function buildRaidMessage({ code, channel }, template = config.discordRaid.message) {
  return template
    .replaceAll('{codigo}', code)
    .replaceAll('{canal}', channel)
    .replace(/[\r\n]+/g, ' ');
}

async function handleMessage(msg, isUpdate) {
  if (msg.channel_id !== config.discordRaid.channelId) return;
  if (isUpdate && !pending.has(msg.id)) return;
  const raid = parseRaidNotice(messageText(msg));
  if (!raid) {
    if (!isUpdate) pending.add(msg.id);
    return;
  }
  pending.delete(msg.id);
  if (sentCodes.has(raid.code)) return;
  sentCodes.add(raid.code);
  try {
    const { login, channel } = await sendFromFirstAccount(buildRaidMessage(raid));
    console.log(`[Discord Raid] ${login} anunciou a raid ${raid.code} (live de ${raid.channel}) em #${channel}.`);
  } catch (error) {
    console.warn(`[Discord Raid] Não foi possível anunciar a raid ${raid.code}: ${error.message}`);
  }
}

function send(payload) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}

function heartbeat() {
  if (!acked) {
    try { ws.close(4000, 'sem heartbeat ack'); } catch {  }
    return;
  }
  acked = false;
  send({ op: 1, d: seq });
}

function scheduleReconnect(delayMs) {
  if (stopped || reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delayMs);
}

function connect() {
  seq = null;
  acked = true;
  ws = new WebSocket(GATEWAY_URL);

  ws.addEventListener('message', (event) => {
    let packet;
    try { packet = JSON.parse(String(event.data)); } catch { return; }
    const { op, d, s, t } = packet;
    if (s != null) seq = s;

    if (op === 10) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = setInterval(heartbeat, d.heartbeat_interval);
      send({
        op: 2,
        d: {
          token: config.discordRaid.token,
          intents: INTENTS,
          properties: { os: process.platform, browser: 'obs-json-bridge', device: 'obs-json-bridge' },
        },
      });
    } else if (op === 11) {
      acked = true;
    } else if (op === 1) {
      send({ op: 1, d: seq });
    } else if (op === 7 || op === 9) {
      try { ws.close(4000, 'reconectar'); } catch {  }
    } else if (op === 0 && t === 'READY') {
      console.log(`[Discord Raid] Conectado como ${d.user?.username}; lendo o canal ${config.discordRaid.channelId}.`);
    } else if (op === 0 && (t === 'MESSAGE_CREATE' || t === 'MESSAGE_UPDATE')) {
      handleMessage(d, t === 'MESSAGE_UPDATE');
    }
  });

  ws.addEventListener('close', (event) => {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    const fatal = FATAL_CLOSE[event.code];
    if (fatal) {
      console.error(`[Discord Raid] Conexão recusada pelo Discord: ${fatal}.`);
      return;
    }
    if (stopped) return;
    console.warn(`[Discord Raid] Conexão encerrada (${event.code}). Reconectando em 5s...`);
    scheduleReconnect(5000);
  });

  ws.addEventListener('error', () => {});
}

export function startDiscordRaid() {
  if (!config.discordRaid) return;
  stopped = false;
  connect();
}

export function stopDiscordRaid() {
  stopped = true;
  clearInterval(heartbeatTimer);
  clearTimeout(reconnectTimer);
  heartbeatTimer = null;
  reconnectTimer = null;
  try { ws?.close(1000); } catch {  }
}
