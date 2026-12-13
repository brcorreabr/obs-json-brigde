import { config } from '../config/env.js';

const IRC_URL = 'wss://irc-ws.chat.twitch.tv:443';
const RECONNECT_MIN_MS = 2000;
const RECONNECT_MAX_MS = 60000;
const DROP_PATTERN = /DROP\s+([^!]+)!\s*(\S+)\s+dropou\s+(.+?)\s*\(([^)]+)\)/i;
const FORGE_PATTERN = /FORJA\s+([^!]+)!\s*(\S+)\s+fundiu\s+(\d+)\s+(.+?)\s+e\s+conseguiu\s+(.+?)\s*\(([^)]+)\)\s*!/i;

let socket = null;
let stopped = false;
let reconnectDelay = RECONNECT_MIN_MS;
let reconnectTimer = null;
let onCommand = null;
let onDrop = null;

export function parseForgeMessage(text) {
  const match = String(text).match(FORGE_PATTERN);
  if (!match) return null;
  const [, title, player, count, inputs, item, rarity] = match;
  return {
    title: `FORJA ${title.trim()}!`,
    player,
    count: Number(count),
    inputs: inputs.trim(),
    item: item.trim(),
    rarity: rarity.trim(),
  };
}

export function parseDropMessage(text) {
  const match = String(text).match(DROP_PATTERN);
  if (!match) return null;
  const [, title, player, item, rarity] = match;
  return { title: `DROP ${title.trim()}!`, player, item: item.trim(), rarity: rarity.trim() };
}

const RAID_HEADER = /^\s*DROPS\s+DA\s+RAID!\s*/i;
const RAID_ITEM = /^(\S+)\s+dropou\s+(.+?)\s*\(([^)]+)\)$/i;
// Só essas raridades de drop de raid são contabilizadas; o resto é ignorado.
const RAID_RARITIES = new Set(['epico', 'imortal', 'arcano', 'celestial']);
const rarityKey = (rarity) => String(rarity || '').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
export const isCountedRaidDrop = (drop) => RAID_RARITIES.has(rarityKey(drop.rarity));

// "DROPS DA RAID! a dropou X (R) | b dropou Y (R) | ..." — o bot quebra em várias
// mensagens e as continuações vêm sem o cabeçalho, só com os itens separados por "|".
export function parseRaidDrops(text) {
  const raw = String(text).trim();
  const hasHeader = RAID_HEADER.test(raw);
  if (!hasHeader && /^DROP\S*\s+[^!]*!/i.test(raw)) return null;
  const segments = raw.replace(RAID_HEADER, '').split(/\s*\|\s*/).filter(Boolean);
  if (!segments.length) return null;
  const drops = [];
  for (const segment of segments) {
    const match = segment.trim().match(RAID_ITEM);
    if (!match) return null;
    const [, player, item, rarity] = match;
    drops.push({ title: 'DROP DA RAID!', player, item: item.trim(), rarity: rarity.trim(), raid: true });
  }
  return drops;
}

function parsePrivmsg(line) {
  const match = line.match(/^:([^!\s]+)!\S+ PRIVMSG #\S+ :(.*)$/);
  return match ? { nick: match[1].toLowerCase(), text: match[2] } : null;
}

function scheduleReconnect(onForge) {
  if (stopped || reconnectTimer) return;
  console.warn(`[Chat] Desconectado. Tentando de novo em ${Math.round(reconnectDelay / 1000)}s...`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect(onForge);
  }, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
}

function connect(onForge) {
  const { channel, botName } = config.twitchChat;
  const ws = new WebSocket(IRC_URL);
  socket = ws;

  ws.addEventListener('open', () => {
    ws.send('PASS SCHMOOPIIE');
    ws.send(`NICK justinfan${Math.floor(10000 + Math.random() * 89999)}`);
    ws.send(`JOIN #${channel}`);
  });

  ws.addEventListener('message', (event) => {
    for (const line of String(event.data).split('\r\n')) {
      if (!line) continue;
      if (line.startsWith('PING')) {
        ws.send(line.replace('PING', 'PONG'));
      } else if (/ 366 /.test(line)) {
        reconnectDelay = RECONNECT_MIN_MS;
        console.log(`[Chat] Lendo o chat de #${channel} (forjas de ${botName}).`);
      } else if (/ RECONNECT/.test(line)) {
        ws.close();
      } else {
        const msg = parsePrivmsg(line);
        if (msg && onCommand && msg.text.startsWith('!')) {
    Promise.resolve()
      .then(() => onCommand(msg))
      .catch((error) => console.warn(`[Chat] Erro no comando: ${error?.message ?? error}`));
        }
        if (!msg || msg.nick !== botName) continue;
        const raidDrops = parseRaidDrops(msg.text);
        if (raidDrops) {
          const counted = raidDrops.filter(isCountedRaidDrop);
          console.log(`[Chat] Drops da raid: ${counted.length} de ${raidDrops.length} item(ns) contabilizados (Épico/Imortal/Arcano/Celestial).`);
          for (const raidDrop of counted) onDrop?.(raidDrop);
          continue;
        }
        const drop = parseDropMessage(msg.text);
        if (drop) {
          console.log(`[Chat] ${drop.title} ${drop.player} dropou ${drop.item} (${drop.rarity})`);
          onDrop?.(drop);
          continue;
        }
        const forge = parseForgeMessage(msg.text);
        if (forge) {
          console.log(`[Chat] ${forge.title} ${forge.player} conseguiu ${forge.item} (${forge.rarity})`);
          onForge?.(forge);
        } else if (/forja/i.test(msg.text)) {
          console.warn(`[Chat] Mensagem de forja fora do formato esperado: ${msg.text}`);
        }
      }
    }
  });

  ws.addEventListener('error', () => {});
  ws.addEventListener('close', () => {
    if (socket === ws) socket = null;
    scheduleReconnect(onForge);
  });
}

export function startTwitchChat(onForge, commandHandler = null, dropHandler = null) {
  if (!config.twitchChat) return;
  stopped = false;
  onCommand = commandHandler;
  onDrop = dropHandler;
  connect(onForge);
}

export function stopTwitchChat() {
  stopped = true;
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  socket?.close();
}
