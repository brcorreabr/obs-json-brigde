// Ponte entre o jogo e a caverna (overlay do projeto editor-de-video, ver EVENTOS.md de lá).
// A bridge serve os arquivos da caverna em /__bridge/caverna/ e manda os eventos por WebSocket
// (/__bridge/caverna/ws), que a caverna já aceita com ?ws=. Cada evento enviado fica no log da bridge
// ([Caverna]) e nos últimos registros de /__bridge/caverna/log.json.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const CAVERNA_PATH = '/__bridge/caverna';
// Pasta das fontes interativas (caverna e as próximas): os arquivos de FONTES_INTERATIVAS_DIR.
export const FILES_PATH = '/__bridge/fontes-interativas';
const LOG_PATH = `${CAVERNA_PATH}/log.json`;
const TEST_PATH = `${CAVERNA_PATH}/teste`;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const LOG_SIZE = 100;
const PING_MS = 30000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8' };

// Eventos especiais do jogo (state.event) para os climas da caverna. O Meteoro de Ouro não tem clima.
const GAME_EVENTS = { halloween: 'abobora', christmas: 'natal', purgatory: 'purgatorio', battle: 'batalha' };
// Raridades com fogos na caverna, cada uma na cor do jogo; abaixo de épico não aparece.
const DROP_RARITY = { epico: 'epico', lendario: 'lendario', imortal: 'imortal', arcano: 'arcano', celestial: 'celestial' };

const rarityKey = (rarity) => String(rarity || '').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();

const highlightText = (h) => (!h ? '-' : typeof h === 'string' ? h : h.total ? `${h.nick} (${h.total})` : h.nick);

export function wsAccept(key) {
  return crypto.createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
}

// Quadro do servidor (sem máscara), com o tamanho em 7, 16 ou 64 bits.
export function wsFrame(text, opcode = 0x1) {
  const data = Buffer.from(text, 'utf8');
  const len = data.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | opcode, len]);
  else if (len < 65536) head = Buffer.from([0x80 | opcode, 126, len >> 8, len & 255]);
  else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, data]);
}

// Converte o que a bridge viu em eventos da caverna. Devolve null quando não há o que mostrar.
export function dropToCaverna(evt, kind = 'drop') {
  const raridade = DROP_RARITY[rarityKey(evt?.rarity)];
  if (!raridade || !evt?.item) return null;
  return { evento: 'drop', raridade, jogador: String(evt.player || ''), item: String(evt.item), origem: evt.raid ? 'drop da raid' : kind };
}

export function stateToCaverna(state, eventKey) {
  if (state?.raid) {
    const raid = typeof state.raid === 'object' ? state.raid : {};
    const nome = raid.name ?? raid.boss ?? raid.channel ?? raid.from ?? 'Raid';
    return { key: 'raid', msg: { evento: 'raid', nome: String(nome), viewers: Number(raid.viewers ?? raid.players ?? 0) || 0, dur: 600 } };
  }
  const key = eventKey(state?.event);
  const evento = GAME_EVENTS[key];
  if (!evento) return { key: '', msg: null };
  const msg = { evento, dur: 3600 };
  if (evento === 'batalha') {
    const b = typeof state.battle === 'object' && state.battle ? state.battle : {};
    msg.a = { nome: String(b.a?.name ?? b.home?.name ?? 'Nós'), pontos: Number(b.a?.score ?? b.home?.score ?? 0) || 0 };
    msg.b = { nome: String(b.b?.name ?? b.away?.name ?? 'Rival'), pontos: Number(b.b?.score ?? b.away?.score ?? 0) || 0 };
  }
  return { key, msg };
}

// O nome vira caminho: caverna-ws -> /caverna/ws.
export const wsNamePath = (name) => `/${String(name).split('-').filter(Boolean).join('/')}`;

// Script posto no topo das páginas HTML servidas: troca ?ws=<nome> por WS_URL + caminho do nome antes de a
// página ler a URL. Sem WS_URL, usa a própria bridge (/__bridge) no mesmo host em que a página foi aberta.
export function wsAliasScript(wsNames, wsBase) {
  const paths = Object.fromEntries([].concat(wsNames).map((n) => [n, wsNamePath(n)]));
  return `<script>(()=>{const q=new URLSearchParams(location.search),p=${JSON.stringify(paths)}[q.get('ws')];if(!p)return;`
    + `q.set('ws',(${JSON.stringify(wsBase)}||((location.protocol==='https:'?'wss://':'ws://')+location.host+'/__bridge'))+p);`
    + `history.replaceState(null,'',location.pathname+'?'+q+location.hash);})();</script>`;
}

// Todas as fontes interativas (caverna, ruinas, ...) recebem os mesmos eventos; cada uma conecta no seu
// WebSocket (/__bridge/<fonte>/ws), e o log mostra quantas de cada estão conectadas.
export function createCaverna({ dir, eventKey, wsNames = ['caverna-ws'], wsBase = '', log = console.log, now = Date.now } = {}) {
  const alias = wsAliasScript(wsNames, wsBase);
  const wsByPath = new Map(wsNames.map((n) => [`/__bridge${wsNamePath(n)}`, n.replace(/-ws$/, '')]));
  const clients = new Map();
  const counts = () => {
    const by = {};
    for (const name of clients.values()) by[name] = (by[name] || 0) + 1;
    return Object.entries(by).map(([n, c]) => `${n} ${c}`).join(', ') || 'nenhuma';
  };
  const history = [];
  let stateKey = '';

  function record(msg, origem) {
    const entry = { at: new Date(now()).toISOString(), origem, enviado: clients.size, evento: msg };
    history.push(entry);
    if (history.length > LOG_SIZE) history.shift();
    const resumo = msg.evento === 'drop' ? `drop ${msg.raridade} (${msg.jogador || '?'} · ${msg.item})`
      : msg.evento === 'raid' ? `raid (${msg.nome}${msg.viewers ? `, ${msg.viewers} espectadores` : ''})`
        : msg.evento === 'destaques' ? `destaques (${['dano', 'apanhou', 'dps', 'curou'].map((k) => `${k} ${highlightText(msg[k])}`).join(' · ')})`
          : msg.evento;
    log(`[Fontes interativas] Evento ${resumo} (${origem}) enviado para ${clients.size} fonte(s) (${counts()}).`);
  }

  function emit(msg, origem) {
    if (!msg) return;
    const { origem: tag, ...payload } = msg;
    const frame = wsFrame(JSON.stringify(payload));
    for (const socket of clients.keys()) {
      try { socket.write(frame); } catch { clients.delete(socket); }
    }
    record(payload, origem || tag || 'bridge');
  }

  // Chamado a cada estado do jogo: só envia quando o evento especial (ou a raid) muda.
  function onState(state) {
    const { key, msg } = stateToCaverna(state, eventKey);
    if (key === stateKey) return;
    const before = stateKey;
    stateKey = key;
    if (msg) emit(msg, `evento do jogo: ${key}`);
    else emit({ evento: 'limpar' }, `fim do evento do jogo: ${before}`);
  }

  function upgrade(req, socket, name = 'caverna') {
    const key = req.headers['sec-websocket-key'];
    if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') { socket.destroy(); return; }
    socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${wsAccept(key)}`, '', ''].join('\r\n'));
    socket.setNoDelay(true);
    clients.set(socket, name);
    log(`[Fontes interativas] Fonte ${name} conectada (${counts()}).`);
    const ping = setInterval(() => { try { socket.write(wsFrame('', 0x9)); } catch {} }, PING_MS);
    const drop = () => {
      clearInterval(ping);
      if (clients.delete(socket)) log(`[Fontes interativas] Fonte ${name} desconectada (${counts()}).`);
    };
    // A caverna não manda nada além de pong/close; um quadro de close (opcode 8) encerra.
    socket.on('data', (buf) => {
      if ((buf[0] & 0x0f) !== 0x8) return;
      try { socket.end(wsFrame('', 0x8)); } catch {}
      drop();
    });
    socket.on('close', drop);
    socket.on('error', drop);
  }

  // Responde às rotas da caverna. Devolve false quando a URL não é dela.
  function handle(req, res, url) {
    const isFile = url.pathname.startsWith(`${FILES_PATH}/`);
    if (!isFile && url.pathname !== LOG_PATH && url.pathname !== TEST_PATH) return false;
    const reply = (status, type, body) => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      res.end(body);
      return true;
    };
    if (url.pathname === LOG_PATH) {
      return reply(200, TYPES['.json'], JSON.stringify({ conectadas: clients.size, porFonte: counts(), eventos: history }));
    }
    if (url.pathname === TEST_PATH) {
      // Disparo manual para testes, só da própria máquina.
      if (!/^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || '')) return reply(403, 'text/plain', 'Forbidden');
      let msg = null;
      try { msg = JSON.parse(url.searchParams.get('json') || 'null'); } catch {}
      msg ||= { evento: url.searchParams.get('evento') || 'drop', raridade: url.searchParams.get('raridade') || 'lendario', jogador: 'Teste', item: 'Item de teste' };
      emit(msg, 'teste manual');
      return reply(200, TYPES['.json'], JSON.stringify({ ok: true, enviado: clients.size, evento: msg }));
    }
    const name = path.basename(decodeURIComponent(url.pathname.slice(FILES_PATH.length + 1)));
    const type = TYPES[path.extname(name)];
    const file = path.join(dir, name);
    if (!type || !fs.existsSync(file)) return reply(404, 'text/plain', 'Not Found');
    if (path.extname(name) !== '.html') return reply(200, type, fs.readFileSync(file));
    const html = fs.readFileSync(file, 'utf8');
    const at = html.search(/<script/i);
    return reply(200, type, at < 0 ? html + alias : html.slice(0, at) + alias + html.slice(at));
  }

  return { handle, upgrade, emit, onState, isWsPath: (p) => wsByPath.get(p) || null, clients, history };
}
