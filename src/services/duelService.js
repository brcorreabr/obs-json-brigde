import { config } from '../config/env.js';
import { fetchRiftProfile, getRiftPlayerNames } from './jsonService.js';
import { getPlayer, listPlayers, savePlayer } from './playerStore.js';
import { setBridgeDuel } from './riftProxy.js';
import { isAutoAccount } from './autoChat.js';

const {
  maxShowMs: CHAT_MS, resultHoldMs: RESULT_HOLD_MS, queueMax: QUEUE_MAX, perUserMax: PER_USER_MAX, command: DUEL_COMMAND,
} = config.tuning.duel;
const LOGIN_PATTERN = /^@?([a-z0-9_]{2,25})$/i;

let timer = null;
let autoTimer = null;
let running = false;
let duelId = 0;
let showing = false;
let current = null;
const queue = [];

function publish() {
  if (!current) { setBridgeDuel(null); return; }
  const first = queue[0];
  const next = first && first.ready ? { a: first.a.name, b: first.b.name } : null;
  setBridgeDuel({ ...current.data, queue: { next, count: queue.length } });
}

function duelRecord(login) {
  const d = getPlayer(login)?.duels || {};
  return { wins: d.wins || 0, losses: d.losses || 0, streak: d.streak || 0 };
}

function recordResult(duel) {
  if (!duel) return;
  const sides = [[duel.loginA, duel.data.a], [duel.loginB, duel.data.b]];
  sides.forEach(([login, fighter], i) => {
    const won = (i === 0) === (duel.winner === 'a');
    const prev = getPlayer(login)?.duels || {};
    const streak = won ? (prev.streak || 0) + 1 : 0;
    const duels = {
      wins: (prev.wins || 0) + (won ? 1 : 0),
      losses: (prev.losses || 0) + (won ? 0 : 1),
      streak,
      best: Math.max(prev.best || 0, streak),
    };
    savePlayer(login, { name: fighter.name, duels });
  });
}

function finishCurrent() {
  recordResult(current);
  current = null;
}

const hasStats = (p) => p && p.stats && Object.keys(p.stats).length > 0;

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Quem pode ser sorteado: logins válidos, sem o bot do jogo, sem nossas contas
// automáticas e sem quem estiver em "exclude". Quem está no jogo agora vem
// primeiro; com includeSaved, quem já tem perfil salvo entra como reserva.
function duelCandidates(exclude = [], { includeSaved = false } = {}) {
  const skip = new Set([...exclude, config.twitchChat?.botName].filter(Boolean).map((n) => String(n).toLowerCase()));
  const ok = (name) => LOGIN_PATTERN.test(name) && !skip.has(name.toLowerCase()) && !isAutoAccount(name);
  const online = [...new Set(getRiftPlayerNames().filter(ok).map((n) => n.toLowerCase()))];
  if (online.length || !includeSaved) return online;
  return listPlayers().filter((p) => hasStats(p) && ok(String(p._id))).map((p) => String(p._id));
}

export function pickDuelOpponent(nick) {
  return shuffled(duelCandidates([nick], { includeSaved: true }))[0] ?? null;
}

// Monta "!duelo a b" com dois jogadores diferentes que estão no jogo agora.
export function buildAutoDuelText() {
  const [a, b] = shuffled(duelCandidates());
  return b ? `${DUEL_COMMAND} ${a} ${b}` : null;
}

// A conta de DUELO_AUTO_CONTA manda o comando no chat; o leitor do chat recebe a
// mensagem de volta e o duelo entra na fila como qualquer outro pedido.
export async function sendAutoDuel(send) {
  if (!running) return null;
  const text = buildAutoDuelText();
  if (!text) {
    console.log('[Duelo] Duelo automático pulado: menos de 2 jogadores no jogo agora.');
    return null;
  }
  try {
    await send(text);
    console.log(`[Duelo] Duelo automático enviado: ${text}`);
    return text;
  } catch (error) {
    console.warn(`[Duelo] Falha ao enviar o duelo automático: ${error?.message ?? error}`);
    return null;
  }
}

export function startAutoDuels(send, intervalMs) {
  stopAutoDuels();
  autoTimer = setInterval(() => { sendAutoDuel(send); }, intervalMs);
  console.log(`[Duelo] Duelo automático a cada ${Math.round(intervalMs / 60000)} min.`);
}

export function stopAutoDuels() {
  clearInterval(autoTimer);
  autoTimer = null;
}

async function loadFighter(login) {
  const key = login.toLowerCase();
  const saved = getPlayer(key);
  const profile = await fetchRiftProfile(key);
  if (profile && (profile.stats || profile.power != null)) {
    const info = {
      name: profile.displayName || saved?.name || login,
      cls: profile.cls ?? saved?.cls,
      fc: profile.power ?? saved?.fc,
      level: profile.level ?? saved?.level,
      stats: profile.stats ?? saved?.stats,
      look: profile.look ?? saved?.look,
    };
    savePlayer(key, info);
    return info;
  }
  if (!hasStats(saved)) return null;
  const { name, cls, fc, level, stats, look } = saved;
  return { name: name || login, cls, fc, level, stats, look };
}

const FIGHT_TARGET_S = 9;
const FIGHT_MAX_S = 13;
const FIGHT_START_S = 1.6;

const num = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

function fighterStats(f) {
  const s = f.stats || {};
  return {
    hp: Math.max(1, num(s.maxHp, 1000)),
    atk: Math.max(1, num(s.atk, 100)),
    def: Math.max(0, num(s.def, 0)),
    interval: Math.min(1.4, Math.max(0.5, 1.2 / Math.sqrt(Math.max(0.5, num(s.aspd, 1))))),
    crit: Math.min(1, Math.max(0, num(s.crit, 0) / 100)),
    critDmg: Math.max(1, num(s.critDmg, 1.5)),
  };
}

const baseDamage = (atk, def) => (atk * atk) / (atk + def);

export function simulateFight(a, b) {
  const sa = fighterStats(a);
  const sb = fighterStats(b);
  const dmgA = baseDamage(sa.atk, sb.def);
  const dmgB = baseDamage(sb.atk, sa.def);
  const dpsA = (dmgA * (1 + sa.crit * (sa.critDmg - 1))) / sa.interval;
  const dpsB = (dmgB * (1 + sb.crit * (sb.critDmg - 1))) / sb.interval;
  const scale = FIGHT_TARGET_S / Math.min(sb.hp / dpsA, sa.hp / dpsB);
  const hp = { a: sa.hp * scale, b: sb.hp * scale };
  const maxHp = { ...hp };
  const side = {
    a: { s: sa, dmg: dmgA, next: FIGHT_START_S + Math.random() * 0.3, foe: 'b' },
    b: { s: sb, dmg: dmgB, next: FIGHT_START_S + 0.25 + Math.random() * 0.3, foe: 'a' },
  };
  const events = [];
  let winner = null;
  while (!winner) {
    const by = side.a.next <= side.b.next ? 'a' : 'b';
    const me = side[by];
    const t = me.next;
    const crit = Math.random() < me.s.crit;
    let dmg = Math.round(me.dmg * (0.9 + Math.random() * 0.2) * (crit ? me.s.critDmg : 1));
    const overtime = t > FIGHT_START_S + FIGHT_MAX_S;
    if (overtime && hp.a / maxHp.a !== hp.b / maxHp.b) {
      const leader = hp.a / maxHp.a > hp.b / maxHp.b ? 'a' : 'b';
      if (by !== leader) { me.next += me.s.interval; continue; }
      dmg = Math.max(dmg, Math.ceil(hp[me.foe]));
    }
    hp[me.foe] = Math.max(0, hp[me.foe] - dmg);
    events.push({ t: Math.round(t * 1000), by, dmg, crit, hp: Number((hp[me.foe] / maxHp[me.foe]).toFixed(4)) });
    if (hp[me.foe] <= 0) winner = by;
    me.next += me.s.interval * (0.92 + Math.random() * 0.16);
  }
  return { winner, events };
}

function showNext() {
  try {
    advanceQueue();
  } catch (error) {
    console.warn(`[Duelo] Erro ao mostrar o próximo duelo: ${error.message}`);
    clearTimeout(timer);
    timer = null;
    showing = false;
    current = null;
    try { publish(); } catch {  }
  }
}

function advanceQueue() {
  clearTimeout(timer);
  timer = null;
  finishCurrent();
  if (running && queue.length && !queue[0].ready) {
    showing = false;
    publish();
    return;
  }
  const next = queue.shift();
  if (!next || !running) {
    showing = false;
    timer = null;
    publish();
    return;
  }
  showing = true;
  duelId += 1;
  const fight = simulateFight(next.a, next.b);
  current = {
    data: {
      id: duelId, mode: 'chat', by: next.by || null,
      a: { ...next.a, record: duelRecord(next.loginA) },
      b: { ...next.b, record: duelRecord(next.loginB) },
      fight,
    },
    loginA: next.loginA,
    loginB: next.loginB,
    winner: fight.winner,
  };
  publish();
  console.log(`[Duelo] ${next.by} pediu: ${next.a.name} x ${next.b.name}` + (queue.length ? ` (${queue.length} na fila)` : ''));
  const lastHit = fight.events.length ? fight.events[fight.events.length - 1].t : 0;
  timer = setTimeout(showNext, Math.min(CHAT_MS, lastHit + RESULT_HOLD_MS));
}

export async function handleDuelCommand({ nick, text }) {
  const [command, ...args] = text.trim().split(/\s+/);
  if (command.toLowerCase() !== DUEL_COMMAND) return;
  const names = args.map((arg) => arg.match(LOGIN_PATTERN)?.[1]).filter(Boolean).slice(0, 2);
  if (args.length && names.length === 0) return;
  if (!running) return;
  // !duelo = quem mandou x alguém sorteado; !duelo a = quem mandou x a; !duelo a b = a x b.
  let pair = names;
  if (names.length === 0) {
    const rival = pickDuelOpponent(nick);
    if (!rival) {
      console.log(`[Duelo] ${nick} pediu duelo aleatório, mas não há com quem sortear.`);
      return;
    }
    pair = [nick, rival];
  } else if (names.length === 1) {
    pair = [nick, names[0]];
  }
  const [first, second] = pair;
  if (first.toLowerCase() === second.toLowerCase()) return;

  const who = String(nick).toLowerCase();
  if (queue.length >= QUEUE_MAX) {
    console.log(`[Duelo] Fila cheia, ignorado: ${nick} pediu ${first} x ${second}`);
    return;
  }
  if (queue.filter((q) => q.who === who).length >= PER_USER_MAX) {
    console.log(`[Duelo] ${nick} já tem ${PER_USER_MAX} duelos na fila, ignorado: ${first} x ${second}`);
    return;
  }

  const slot = { by: nick, who, loginA: first.toLowerCase(), loginB: second.toLowerCase(), a: null, b: null, ready: false };
  queue.push(slot);
  publish();
  let a;
  let b;
  try {
    [a, b] = await Promise.all([loadFighter(first), loadFighter(second)]);
  } catch (error) {
    console.warn(`[Duelo] Erro ao carregar perfis de ${first} x ${second}: ${error.message}`);
  }
  if (!queue.includes(slot)) return;
  if (!a || !b) {
    queue.splice(queue.indexOf(slot), 1);
    console.log(`[Duelo] ${nick} pediu ${first} x ${second}, mas falta perfil de ${!a ? first : second}.`);
  } else {
    Object.assign(slot, { a, b, ready: true });
    if (showing) console.log(`[Duelo] ${nick} pediu ${a.name} x ${b.name}: entrou na fila (posição ${queue.indexOf(slot) + 1}).`);
  }
  if (!showing) showNext();
  else publish();
}

export function startDuels() {
  if (running) return;
  running = true;
}

export function stopDuels() {
  stopAutoDuels();
  running = false;
  showing = false;
  queue.length = 0;
  clearTimeout(timer);
  timer = null;
  finishCurrent();
  setBridgeDuel(null);
}
