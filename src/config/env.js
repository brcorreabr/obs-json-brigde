import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { ZONES } from './zones.js';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function resolveProjectPath(value) {
  const raw = value?.trim().replace(/[\\/]+$/, '');
  if (!raw) return '';
  const isAbsolute = /^[a-zA-Z]:[\\/]/.test(raw) || /^[\\/]{2}/.test(raw)
    || (process.platform !== 'win32' && raw.startsWith('/'));
  const full = isAbsolute ? raw : path.join(PROJECT_ROOT, raw.replace(/^[\\/]+/, ''));
  return full.replace(/\\/g, '/');
}

dotenv.config({ quiet: true });

const interval = Number(process.env.POLLING_INTERVAL_MS);
const DEFAULT_RIFTSTREAM_API = 'https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com';

function parseRiftstream(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const match = url.pathname.match(/^\/overlay\/([^/]+)\/?$/);
    const key = url.searchParams.get('key');
    if (!url.hostname.endsWith('riftstream.com.br') || !match || !key) return null;
    return {
      channel: decodeURIComponent(match[1]),
      key,
      apiUrl: (process.env.RIFTSTREAM_API_URL || DEFAULT_RIFTSTREAM_API).replace(/\/$/, ''),
    };
  } catch {
    return null;
  }
}

export function maskUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.searchParams.has('key')) url.searchParams.set('key', '***');
    return url.toString();
  } catch {
    return rawUrl;
  }
}

export const config = {
  obs: {
    url: process.env.OBS_WS_URL || 'ws://127.0.0.1:4455',
    password: process.env.OBS_WS_PASSWORD,
    sceneName: process.env.OBS_SCENE_NAME,
    reconnectDelayMs: 5000,
  },
  polling: {
    url: process.env.JSON_SOURCE_URL,
    interval: Number.isFinite(interval) && interval > 0 ? interval : 5000,
    timeoutMs: 4000,
  },
  riftstream: parseRiftstream(process.env.JSON_SOURCE_URL),
};

const proxyPort = Number(process.env.RIFTSTREAM_PROXY_PORT);
const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '::1'];
const WILDCARD_HOSTS = ['0.0.0.0', '::'];

function buildRiftProxy() {
  const host = process.env.RIFTSTREAM_PROXY_HOST?.trim() || '127.0.0.1';
  const isWildcard = WILDCARD_HOSTS.includes(host);
  const withPort = (name) => `${name.includes(':') ? `[${name}]` : name}:${proxyPort}`.toLowerCase();
  const extra = (process.env.RIFTSTREAM_PROXY_ALLOWED_HOSTS ?? '')
    .split(',').map((h) => h.trim()).filter(Boolean);
  const names = [...LOOPBACK_HOSTS, ...(isWildcard ? [] : [host]), ...extra];
  return {
    host,
    publicHost: isWildcard ? '127.0.0.1' : host,
    isLoopback: LOOPBACK_HOSTS.includes(host) || host.startsWith('127.'),
    allowedHosts: new Set(names.map(withPort)),
    port: proxyPort,
    siteUrl: new URL(process.env.JSON_SOURCE_URL).origin,
    apiUrl: config.riftstream.apiUrl,
    staleAfterMs: 90000,
  };
}

config.riftProxy = config.riftstream && Number.isInteger(proxyPort) && proxyPort > 0 ? buildRiftProxy() : null;

const riftSourceName = process.env.OBS_FONTE_RIFT?.trim();
config.obs.riftSource = riftSourceName && config.riftstream
  ? {
      name: riftSourceName,
      url: config.riftProxy
        ? `http://${config.riftProxy.publicHost}:${config.riftProxy.port}/overlay/${encodeURIComponent(config.riftstream.channel)}?key=${encodeURIComponent(config.riftstream.key)}`
        : process.env.JSON_SOURCE_URL,
      width: 1920,
      height: 480,
    }
  : null;

const TEXT_OUTLINE = '-2px 0 #000, 2px 0 #000, 0 -2px #000, 0 2px #000, -2px -2px #000, 2px 2px #000, -2px 2px #000, 2px -2px #000';
const CHARACTER_CSS = [
  'html, body, body * { background: transparent !important; background-color: transparent !important; border-color: transparent !important; box-shadow: none !important; clip-path: none !important; }',
  'html, body { margin: 0 !important; overflow: hidden !important; }',
  'body * { visibility: hidden !important; }',
  'html:root { height: 100vh !important; box-sizing: border-box; background: linear-gradient(180deg, #1f1638 0%, #2c2050 40%, #3d2c6a 66%, #19132e 66.5%, #120e22 85%, #0c0918 100%) !important; }',
  'canvas[width="224"] { visibility: visible !important; position: fixed !important; top: 72px !important; left: 0 !important; right: 0 !important; bottom: auto !important; margin: 0 auto !important; width: 448px !important; height: 448px !important; z-index: 2147483646 !important; }',
  `body::before, body::after, html::after { visibility: visible !important; position: fixed; left: 0; right: 0; text-align: center; color: #fff; font-family: "RS Clean", Silkscreen, ui-monospace, Consolas, monospace; white-space: pre; font-weight: 700; z-index: 2147483647; text-shadow: ${TEXT_OUTLINE}; }`,
  'body::before { top: 8px; font-size: 40px; line-height: 56px; }',
  'body::after { top: 526px; font-size: 32px; line-height: 50px; letter-spacing: -1px; color: #ffd84a; }',
  'html::after { top: 580px; font-size: 29px; line-height: 40px; }',
].join('\n');

const characterSourceName = process.env.OBS_FONTE_PERSONAGEM?.trim();
const characterInterval = Number(process.env.OBS_PERSONAGEM_INTERVALO_MS);
config.obs.characterSource = characterSourceName && config.riftstream
  ? {
      name: characterSourceName,
      siteUrl: new URL(process.env.JSON_SOURCE_URL).origin,
      bridgeUrl: config.riftProxy ? `http://${config.riftProxy.publicHost}:${config.riftProxy.port}/__bridge/personagem` : null,
      interval: Number.isFinite(characterInterval) && characterInterval >= 3000 ? characterInterval : 10000,
      topCount: 10,
      width: 768,
      height: 720,
      css: CHARACTER_CSS,
      fadeMs: 500,
      loadMs: 1500,
    }
  : null;

const top10SourceName = process.env.OBS_FONTE_TOP10?.trim();
config.obs.top10Source = top10SourceName && config.riftProxy
  ? {
      name: top10SourceName,
      url: `http://${config.riftProxy.publicHost}:${config.riftProxy.port}/__bridge/top10`,
      width: 560,
      height: 440,
    }
  : null;

const forgeSourceName = process.env.OBS_FONTE_FORJA?.trim();
config.obs.forgeSource = forgeSourceName && config.riftProxy
  ? {
      name: forgeSourceName,
      url: `http://${config.riftProxy.publicHost}:${config.riftProxy.port}/__bridge/forja`,
      width: 800,
      height: 200,
    }
  : null;

const dropSourceName = process.env.OBS_FONTE_DROP?.trim();
config.obs.dropSource = dropSourceName && config.riftProxy
  ? {
      name: dropSourceName,
      url: `http://${config.riftProxy.publicHost}:${config.riftProxy.port}/__bridge/drops`,
      width: 800,
      height: 200,
    }
  : null;

const topPageSource = (envName, path, width = 560, height = 360) => {
  const name = process.env[envName]?.trim();
  return name && config.riftProxy
    ? { name, url: `http://${config.riftProxy.publicHost}:${config.riftProxy.port}${path}`, width, height }
    : null;
};
config.obs.topForgesSource = topPageSource('OBS_FONTE_TOP_FORJAS', '/__bridge/top-forjas');
config.obs.topDropsSource = topPageSource('OBS_FONTE_TOP_DROPS', '/__bridge/top-drops');
config.obs.duelSource = topPageSource('OBS_FONTE_DUELO', '/__bridge/duelo', 520, 250);
config.obs.liveTotalsSource = topPageSource('OBS_FONTE_FORJAS_LIVE', '/__bridge/forjas-live', 480, 360);
config.obs.spotifySource = topPageSource('OBS_FONTE_SPOTIFY', '/__bridge/spotify', 600, 160);

const spotifyClientId = process.env.SPOTIFY_CLIENT_ID?.trim();
config.spotify = spotifyClientId && config.riftProxy
  ? {
      clientId: spotifyClientId,
      redirectUri: `http://127.0.0.1:${config.riftProxy.port}/__bridge/spotify/callback`,
      loginUrl: `http://127.0.0.1:${config.riftProxy.port}/__bridge/spotify/login`,
      intervalMs: Math.max(2000, Number(process.env.SPOTIFY_INTERVALO_MS) || 5000),
    }
  : null;

const twitchChannel = (process.env.TWITCH_CANAL?.trim() || config.riftstream?.channel || '')
  .replace(/^#/, '').toLowerCase();
config.twitchChat = twitchChannel
  ? { channel: twitchChannel, botName: (process.env.TWITCH_BOT?.trim() || 'RiftStreamBot').toLowerCase() }
  : null;

const splitTokens = (value) => (value || '').split(',').map((token) => token.trim().replace(/^oauth:/i, ''));
const autoAccess = splitTokens(process.env.TWITCH_AUTO_TOKENS);
const autoRefresh = splitTokens(process.env.TWITCH_AUTO_REFRESH_TOKENS);
const autoAccounts = Array.from({ length: Math.max(autoAccess.length, autoRefresh.length) }, (_, i) => ({
  access: autoAccess[i] || '',
  refresh: autoRefresh[i] || '',
})).filter((account) => account.access || account.refresh);
config.autoChat = autoAccounts.length
  ? {
      accounts: autoAccounts,
      message: process.env.TWITCH_AUTO_MENSAGEM?.trim() || '$jogar',
      intervalMs: Math.max(1, Number(process.env.TWITCH_AUTO_INTERVALO_MIN) || 60) * 60000,
      staggerMs: Math.max(0, Number(process.env.TWITCH_AUTO_ATRASO_S) || 5) * 1000,
    }
  : null;

const discordToken = process.env.DISCORD_BOT_TOKEN?.trim().replace(/^Bot\s+/i, '');
config.discordRaid = discordToken
  ? {
      token: discordToken,
      channelId: process.env.DISCORD_RAID_CANAL_ID?.trim() || '',
      message: process.env.DISCORD_RAID_MENSAGEM?.trim()
        || 'Raid do RiftStream iniciada $raid {codigo} na live https://www.twitch.tv/{canal}',
    }
  : null;

const notifSetting = process.env.DISCORD_NOTIF_CANAIS?.trim() ?? 'eventos,chat-geral';
const notifChannels = /^(off|0|false|nao|não)$/i.test(notifSetting)
  ? []
  : notifSetting.split(',').map((name) => name.trim().replace(/^#/, '').toLowerCase()).filter(Boolean);
config.discordNotifications = notifChannels.length
  ? {
      channels: notifChannels,
      logFile: resolveProjectPath(process.env.DISCORD_NOTIF_LOG) || resolveProjectPath('logs/discord-notificacoes.log'),
      intervalMs: 2000,
      cocoonMessage: process.env.DISCORD_CASULO_AVISO?.trim()
        || '',
      raidMessage: process.env.DISCORD_RAID_MENSAGEM?.trim()
        || '',
    }
  : null;

const zonePrefix = process.env.OBS_ZONA_PREFIXO?.trim();
config.obs.zoneGroup = process.env.OBS_ZONA_GRUPO?.trim() || 'fontes-zonas';
config.obs.forgeGroup = process.env.OBS_FORJA_GRUPO?.trim() || 'fontes-forja';
config.obs.dropGroup = process.env.OBS_DROP_GRUPO?.trim() || 'fontes-drop';
const zoneFolder = resolveProjectPath(process.env.OBS_ZONA_PASTA);
config.obs.zoneSources = zonePrefix && config.riftstream
  ? ZONES.map(({ slug, name }) => ({
      slug,
      zoneName: name,
      name: `${zonePrefix}-${slug}`,
      file: resolveProjectPath(process.env[`OBS_ZONA_VIDEO_${slug.toUpperCase()}`])
        || (zoneFolder ? `${zoneFolder}/${slug}.mp4` : ''),
    }))
  : null;

if (!config.obs.password || !config.polling.url) {
  console.error('Erro Crítico: OBS_WS_PASSWORD e JSON_SOURCE_URL são obrigatórios no arquivo .env');
  process.exit(1);
}

if (process.env.RIFTSTREAM_PROXY_PORT && !config.riftProxy) {
  console.error('Erro Crítico: RIFTSTREAM_PROXY_PORT exige uma porta válida e JSON_SOURCE_URL com o link do overlay RiftStream');
  process.exit(1);
}

if (process.env.OBS_FONTE_RIFT && !config.obs.riftSource) {
  console.error('Erro Crítico: OBS_FONTE_RIFT exige JSON_SOURCE_URL com o link do overlay RiftStream');
  process.exit(1);
}

if (config.obs.riftSource && !config.obs.sceneName) {
  console.error('Erro Crítico: OBS_SCENE_NAME é obrigatório quando OBS_FONTE_RIFT está definido');
  process.exit(1);
}

if (process.env.OBS_FONTE_PERSONAGEM && !config.obs.characterSource) {
  console.error('Erro Crítico: OBS_FONTE_PERSONAGEM exige JSON_SOURCE_URL com o link do overlay RiftStream');
  process.exit(1);
}

if (config.obs.characterSource && !config.obs.sceneName) {
  console.error('Erro Crítico: OBS_SCENE_NAME é obrigatório quando OBS_FONTE_PERSONAGEM está definido');
  process.exit(1);
}

if (process.env.OBS_FONTE_TOP10 && !config.obs.top10Source) {
  console.error('Erro Crítico: OBS_FONTE_TOP10 exige o proxy ligado (RIFTSTREAM_PROXY_PORT e JSON_SOURCE_URL do overlay RiftStream)');
  process.exit(1);
}

if (config.obs.top10Source && !config.obs.sceneName) {
  console.error('Erro Crítico: OBS_SCENE_NAME é obrigatório quando OBS_FONTE_TOP10 está definido');
  process.exit(1);
}

if (process.env.OBS_FONTE_FORJA && !config.obs.forgeSource) {
  console.error('Erro Crítico: OBS_FONTE_FORJA exige o proxy ligado (RIFTSTREAM_PROXY_PORT e JSON_SOURCE_URL do overlay RiftStream)');
  process.exit(1);
}

if (config.obs.forgeSource && !config.obs.sceneName) {
  console.error('Erro Crítico: OBS_SCENE_NAME é obrigatório quando OBS_FONTE_FORJA está definido');
  process.exit(1);
}

if (process.env.OBS_FONTE_DROP && !config.obs.dropSource) {
  console.error('Erro Crítico: OBS_FONTE_DROP exige o proxy ligado (RIFTSTREAM_PROXY_PORT e JSON_SOURCE_URL do overlay RiftStream)');
  process.exit(1);
}

if (config.obs.dropSource && !config.obs.sceneName) {
  console.error('Erro Crítico: OBS_SCENE_NAME é obrigatório quando OBS_FONTE_DROP está definido');
  process.exit(1);
}

for (const [envName, source] of [
  ['OBS_FONTE_TOP_FORJAS', config.obs.topForgesSource], ['OBS_FONTE_TOP_DROPS', config.obs.topDropsSource],
  ['OBS_FONTE_DUELO', config.obs.duelSource], ['OBS_FONTE_FORJAS_LIVE', config.obs.liveTotalsSource],
  ['OBS_FONTE_SPOTIFY', config.obs.spotifySource],
]) {
  if (process.env[envName] && !source) {
    console.error(`Erro Crítico: ${envName} exige o proxy ligado (RIFTSTREAM_PROXY_PORT e JSON_SOURCE_URL do overlay RiftStream)`);
    process.exit(1);
  }
  if (source && !config.obs.sceneName) {
    console.error(`Erro Crítico: OBS_SCENE_NAME é obrigatório quando ${envName} está definido`);
    process.exit(1);
  }
}

if (process.env.SPOTIFY_CLIENT_ID?.trim() && !config.spotify) {
  console.error('Erro Crítico: SPOTIFY_CLIENT_ID exige o proxy ligado (RIFTSTREAM_PROXY_PORT e JSON_SOURCE_URL do overlay RiftStream)');
  process.exit(1);
}

if (config.obs.spotifySource && !config.spotify) {
  console.error('Erro Crítico: OBS_FONTE_SPOTIFY exige SPOTIFY_CLIENT_ID');
  process.exit(1);
}

if (config.obs.forgeSource && !config.twitchChat) {
  console.error('Erro Crítico: OBS_FONTE_FORJA exige TWITCH_CANAL (ou o canal no link do overlay RiftStream)');
  process.exit(1);
}

if (config.discordRaid && !/^\d+$/.test(config.discordRaid.channelId)) {
  console.error('Erro Crítico: DISCORD_BOT_TOKEN exige DISCORD_RAID_CANAL_ID com o ID numérico do canal de avisos de raid');
  process.exit(1);
}

if (config.discordRaid && (!config.autoChat || !config.twitchChat)) {
  console.error('Erro Crítico: DISCORD_BOT_TOKEN exige TWITCH_AUTO_TOKENS (a 1ª conta envia o aviso) e TWITCH_CANAL');
  process.exit(1);
}

if (process.env.OBS_ZONA_PREFIXO && !config.obs.zoneSources) {
  console.error('Erro Crítico: OBS_ZONA_PREFIXO exige JSON_SOURCE_URL com o link do overlay RiftStream');
  process.exit(1);
}

if (config.obs.zoneSources && !config.obs.sceneName) {
  console.error('Erro Crítico: OBS_SCENE_NAME é obrigatório quando OBS_ZONA_PREFIXO está definido');
  process.exit(1);
}
