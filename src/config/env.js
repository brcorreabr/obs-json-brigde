import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { BACKGROUNDS } from './zones.js';
import { RARITY_ORDER } from './rarities.js';

// Modo offstream (src/offstream.js): só $jogar automático + leitura do Discord, sem OBS/overlay.
const OFFSTREAM = /^offstream$/i.test(process.env.BRIDGE_MODO || '');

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
      search: url.search,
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
        ? `http://${config.riftProxy.publicHost}:${config.riftProxy.port}/overlay/${encodeURIComponent(config.riftstream.channel)}${config.riftstream.search}`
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
config.obs.zoneInfoSource = topPageSource('OBS_FONTE_ZONA_INFO', '/__bridge/zona', 560, 230);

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

// !recomendacao <player> (alias !ficha): contas extras que podem disparar, além de streamer/mods/VIPs/subs
// (padrão: dono do canal), e conta que responde.
const recomendacaoContas = (process.env.RECOMENDACAO_CONTAS || twitchChannel).split(',')
  .map((login) => login.trim().replace(/^@/, '').toLowerCase()).filter(Boolean);
config.recomendacao = config.twitchChat && recomendacaoContas.length
  ? { contas: recomendacaoContas, conta: (process.env.RECOMENDACAO_CONTA_RESPOSTA?.trim() || twitchChannel).toLowerCase() }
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
      // Canal do $jogar automático: no offstream, OFFSTREAM_CANAL (vazio = TWITCH_CANAL).
      channel: (OFFSTREAM && process.env.OFFSTREAM_CANAL?.trim() ? process.env.OFFSTREAM_CANAL.trim() : twitchChannel)
        .replace(/^#/, '').toLowerCase(),
    }
  : null;
config.offstream = OFFSTREAM;

// Boas-vindas na 1ª mensagem de alguém no chat (enviada pela 1ª conta de TWITCH_AUTO_TOKENS).
const welcomeText = process.env.TWITCH_BOAS_VINDAS?.trim()
  || 'Estamos jogando RiftStream: seu herói luta sozinho no overlay contra ondas de monstros. Digite $jogar para entrar! Controle seu personagem em https://riftstream.com.br/character';
const welcomeMinutesRaw = process.env.TWITCH_BOAS_VINDAS_INTERVALO_MIN?.trim();
const welcomeMinutes = welcomeMinutesRaw && Number.isFinite(Number(welcomeMinutesRaw)) ? Number(welcomeMinutesRaw) : 5;
config.welcomeChat = config.autoChat && config.twitchChat && !/^(off|0|false|nao|não)$/i.test(welcomeText)
  ? {
      message: welcomeText,
      cooldownMs: Math.max(0, welcomeMinutes) * 60000,
    }
  : null;

const aliveText = process.env.TWITCH_VIVO_MENSAGEM?.trim()
  || '{nick} seu personagem ainda não apareceu no overlay, tente mandar $jogar de novo.';
const aliveWaitSeconds = envNumber('TWITCH_VIVO_ESPERA_S', 15);
const aliveSeconds = envNumber('TWITCH_VIVO_INTERVALO_S', 60);
const aliveRetries = envNumber('TWITCH_VIVO_TENTATIVAS', 3);
const aliveRetrySeconds = envNumber('TWITCH_VIVO_TENTATIVA_S', 3);
config.aliveNotice = config.autoChat && config.twitchChat && !/^(off|0|false|nao|não)$/i.test(aliveText)
  ? {
      message: aliveText,
      cooldownMs: Math.max(0, aliveSeconds) * 1000,
      // Espera mínima desde a mensagem antes de avisar; novas tentativas na API e o intervalo entre elas.
      minWaitMs: Math.max(0, aliveWaitSeconds) * 1000,
      retries: Math.max(0, Math.floor(aliveRetries)),
      retryMs: Math.max(0.5, aliveRetrySeconds) * 1000,
      // Conta que manda o aviso (vazio = 1ª conta de TWITCH_AUTO_TOKENS).
      account: (process.env.TWITCH_VIVO_CONTA ?? 'botchedaro').trim().replace(/^@/, ''),
    }
  : null;

// Respostas automáticas a perguntas do chat sobre o jogo e os comandos (textos em config/chatFaq.js).
// FAQ_CHAT=off desliga; FAQ_CHAT_CONTA é a conta que responde (precisa estar em TWITCH_AUTO_TOKENS).
const faqMinutes = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
};
config.chatFaq = config.autoChat && config.twitchChat && !/^(off|0|false|nao|não)$/i.test(process.env.FAQ_CHAT?.trim() ?? '')
  ? {
      account: (process.env.FAQ_CHAT_CONTA?.trim() || 'botchedaro').replace(/^@/, '').toLowerCase(),
      globalCooldownMs: faqMinutes('FAQ_CHAT_INTERVALO_S', 15) * 1000,
      topicCooldownMs: faqMinutes('FAQ_CHAT_ASSUNTO_MIN', 3) * 60000,
      userCooldownMs: faqMinutes('FAQ_CHAT_PESSOA_MIN', 1) * 60000,
    }
  : null;

// Fontes interativas (overlays do projeto editor-de-video): a bridge serve os arquivos de FONTES_INTERATIVAS_DIR
// em /__bridge/fontes-interativas/ (ex.: caverna.html). A caverna recebe os eventos do jogo (drops, forjas, eventos especiais, raids) por WebSocket.
// WS_URL: base dos WebSockets da bridge para as fontes (ex.: ws://127.0.0.1:8787/__bridge). Vazio = a própria
// bridge, no mesmo host em que a página foi aberta. Cada fonte usa ?ws=<nome>, e o nome vira caminho:
// caverna-ws -> WS_URL + /caverna/ws.
config.wsUrl = (process.env.WS_URL?.trim() || '').replace(/\/+$/, '');

// CAVERNA=off desliga. Na URL da fonte basta ?ws=<CAVERNA_WS_NOME> (padrão caverna-ws).
config.caverna = config.riftProxy && !/^(off|0|false|nao|não)$/i.test(process.env.CAVERNA?.trim() ?? '')
  ? {
      dir: resolveProjectPath(process.env.FONTES_INTERATIVAS_DIR?.trim() || '../editor-de-video/output/obs'),
      // Um WebSocket por fonte interativa, todos com os mesmos eventos: caverna-ws -> /caverna/ws, ruinas-ws -> /ruinas/ws.
      wsNames: [process.env.CAVERNA_WS_NOME?.trim() || 'caverna-ws', process.env.RUINAS_WS_NOME?.trim() || 'ruinas-ws'],
      wsBase: config.wsUrl,
    }
  : null;

// Duelo automático: a conta de DUELO_AUTO_CONTA (vazio = 1ª conta) manda "!duelo a b" com dois jogadores
// sorteados entre quem está no jogo. 0/off desliga.
const autoDuelRaw = process.env.DUELO_AUTO_INTERVALO_MIN?.trim() ?? '';
const autoDuelMin = /^(off|false|nao|não)$/i.test(autoDuelRaw) ? 0
  : autoDuelRaw && Number.isFinite(Number(autoDuelRaw)) ? Number(autoDuelRaw) : 30;
config.autoDuel = config.autoChat && config.twitchChat && config.riftProxy && autoDuelMin > 0
  ? { intervalMs: Math.max(1, autoDuelMin) * 60000, account: process.env.DUELO_AUTO_CONTA?.trim().replace(/^@/, '') || '' }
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
      windowPollMs: envNumber('DISCORD_LER_JANELA_S', 20, 0) * 1000,
      cocoonMessage: process.env.DISCORD_CASULO_AVISO?.trim()
        || '',
      raidMessage: process.env.DISCORD_RAID_MENSAGEM?.trim()
        || '',
      raidJoin: /^(off|0|false|nao|não)$/i.test(process.env.DISCORD_RAID_ENTRAR?.trim() ?? '')
        ? null
        : {
            message: process.env.DISCORD_RAID_ENTRAR?.trim() || '$raid {codigo}',
            channel: (process.env.DISCORD_RAID_ENTRAR_CANAL?.trim() || '').replace(/^#/, '').toLowerCase(),
            readTimeoutMs: envNumber('DISCORD_RAID_LEITURA_S', 60, 5) * 1000,
            greeting: /^(off|0|false|nao|não)$/i.test(process.env.DISCORD_RAID_SAUDACAO?.trim() ?? '')
              ? ''
              : process.env.DISCORD_RAID_SAUDACAO?.trim() || '{saudacao} HeyGuys',
            // "login=texto;login2=texto": saudação própria de cada conta (as outras usam a geral).
            greetingByAccount: Object.fromEntries((process.env.DISCORD_RAID_SAUDACAO_CONTAS ?? '')
              .split(';').map((pair) => pair.split('='))
              .filter(([login, ...text]) => login?.trim() && text.join('=').trim())
              .map(([login, ...text]) => [login.trim().replace(/^@/, '').toLowerCase(), text.join('=').trim()])),
            delayMs: envNumber('DISCORD_RAID_ESPERA_S', 45, 0) * 1000,
          },
    }
  : null;

// Raids de outros canais: lê o chat da live até o "DROPS DA RAID!" (no máximo
// RAID_LEITURA_LIMITE_MIN) e, RAID_JOGAR_ATRASO_MIN depois do FIM da raid, manda "$jogar"
// no nosso chat pelas contas de RAID_JOGAR_CONTAS (antes disso o "$jogar" tiraria as contas da raid).
const jogarDelaySetting = process.env.RAID_JOGAR_ATRASO_MIN?.trim() ?? '';
const jogarOff = /^(off|0|false|nao|não)$/i.test(jogarDelaySetting);
config.raidWatch = {
  limitMs: envNumber('RAID_LEITURA_LIMITE_MIN', 25, 1) * 60000,
  settleMs: 15000,
  jogar: jogarOff
    ? null
    : {
        delayMs: envNumber('RAID_JOGAR_ATRASO_MIN', 0.5, 0) * 60000,
        message: process.env.RAID_JOGAR_MENSAGEM?.trim() || '$jogar',
        accounts: (process.env.RAID_JOGAR_CONTAS?.trim() || 'correabrunoo,botchedaro')
          .split(',').map((login) => login.trim().replace(/^@/, '').toLowerCase()).filter(Boolean),
      },
};

// Chat da Twitch no admin: guarda as mensagens das últimas CHAT_HISTORICO_HORAS em
// data/chat-twitch.json, para não perdê-las ao reiniciar a bridge (0 = não guarda).
config.chatPanel = {
  historyMs: envNumber('CHAT_HISTORICO_HORAS', 6, 0) * 3600000,
  emotes7tv: !/^(off|0|false|nao|não)$/i.test(process.env.CHAT_EMOTES_7TV?.trim() ?? ''),
};

const zonePrefix = process.env.OBS_ZONA_PREFIXO?.trim();
config.obs.zoneGroup = process.env.OBS_ZONA_GRUPO?.trim() || 'fontes-zonas';
config.obs.forgeGroup = process.env.OBS_FORJA_GRUPO?.trim() || 'fontes-forja';
config.obs.dropGroup = process.env.OBS_DROP_GRUPO?.trim() || 'fontes-drop';
// Posição/tamanho/ordem predefinidos para fontes criadas do zero ("nenhum" desliga).
const layoutFile = process.env.OBS_LAYOUT_ARQUIVO?.trim();
config.obs.layoutFile = /^(nenhum|off)$/i.test(layoutFile ?? '')
  ? ''
  : resolveProjectPath(layoutFile) || resolveProjectPath('src/config/obs-layout.json');
const zoneFolder = resolveProjectPath(process.env.OBS_ZONA_PASTA);
config.obs.zoneSources = zonePrefix && config.riftstream
  ? BACKGROUNDS.map(({ slug, name }) => ({
      slug,
      zoneName: name,
      name: `${zonePrefix}-${slug}`,
      file: resolveProjectPath(process.env[`OBS_ZONA_VIDEO_${slug.toUpperCase()}`])
        || (zoneFolder ? `${zoneFolder}/${slug}.mp4` : ''),
    }))
  : null;

// Ajustes finos: valor do .env quando é um número válido >= min, senão o padrão.
function envNumber(name, fallback, min = 0) {
  const raw = process.env[name]?.trim();
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) && value >= min ? value : fallback;
}

const envColor = (name, fallback) => {
  const raw = process.env[name]?.trim();
  return raw && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(raw) ? raw : fallback;
};

export { RARITY_ORDER };
const normalizeRarity = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
// Vazio = padrão; "nenhuma" = nenhuma raridade conta para raid.
const raidRarities = (process.env.RAID_RARIDADES?.trim() || 'epico,imortal,arcano,celestial')
  .split(',').map(normalizeRarity).filter((r) => RARITY_ORDER.includes(r));

config.tuning = {
  duel: {
    command: (process.env.DUELO_COMANDO?.trim() || '!duelo').toLowerCase(),
    maxShowMs: envNumber('DUELO_MAX_MS', 30000, 5000),
    resultHoldMs: envNumber('DUELO_RESULTADO_MS', 8000, 0),
    queueMax: Math.floor(envNumber('DUELO_FILA_MAX', 5, 1)),
    perUserMax: Math.floor(envNumber('DUELO_POR_USUARIO', 2, 1)),
  },
  forge: {
    showMs: envNumber('FORJA_EXIBIR_MS', 8000, 1000),
    rotateMs: envNumber('FORJA_ROTACAO_MS', 5000, 1000),
    maxShown: Math.floor(envNumber('FORJA_MAX', 10, 1)),
    history: Math.floor(envNumber('FORJA_HISTORICO', 20, 1)),
  },
  liveGapMs: envNumber('LIVE_INTERVALO_HORAS', 6, 0.1) * 60 * 60 * 1000,
  raidRarities: new Set(raidRarities),
  classColors: {
    warrior: envColor('COR_GUERREIRO', '#ff4a4a'),
    archer: envColor('COR_ARQUEIRO', '#4ade5a'),
    cleric: envColor('COR_CLERIGO', '#ffd84a'),
  },
  cocoonCooldownMs: envNumber('DISCORD_CASULO_COOLDOWN_S', 60, 0) * 1000,
  runsKept: Math.floor(envNumber('RUNS_GUARDADAS', 50, 1)),
  runsShown: Math.floor(envNumber('RUNS_EXIBIDAS', 10, 1)),
  fadeFrameMs: envNumber('OBS_FADE_FRAME_MS', 33, 10),
  poll: {
    character: envNumber('ATUALIZA_PERSONAGEM_MS', 1000, 250),
    forge: envNumber('ATUALIZA_FORJA_MS', 1000, 250),
    liveTotals: envNumber('ATUALIZA_FORJAS_LIVE_MS', 2000, 250),
    zoneInfo: envNumber('ATUALIZA_ZONA_MS', 1000, 250),
    spotify: envNumber('ATUALIZA_SPOTIFY_MS', 1000, 250),
    runs: envNumber('ATUALIZA_RUNS_MS', 5000, 250),
    top10: envNumber('ATUALIZA_TOP10_MS', 2000, 250),
    topForges: envNumber('ATUALIZA_TOP_FORJAS_MS', 2000, 250),
    duel: envNumber('ATUALIZA_DUELO_MS', 1000, 250),
  },
};

if (!OFFSTREAM && (!config.obs.password || !config.polling.url)) {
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
  ['OBS_FONTE_SPOTIFY', config.obs.spotifySource], ['OBS_FONTE_ZONA_INFO', config.obs.zoneInfoSource],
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
