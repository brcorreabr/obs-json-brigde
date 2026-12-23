import fs from 'node:fs';
import { config } from '../config/env.js';

// Guarda onde cada run terminou (rodada-onda) para o gráfico das últimas runs.
// Fonte principal: o relatório de wipe que o overlay envia (POST /report com cleared:false).
// Reserva: o estado do canal; quando zone/wave volta para trás, a run anterior acabou.

const RUNS_FILE = new URL('../../data/ultimas-runs.json', import.meta.url);
const RUNS_KEPT = config.tuning.runsKept;
// Nunca mostra mais do que fica guardado.
export const RUNS_SHOWN = Math.min(config.tuning.runsShown, RUNS_KEPT);
const WAVES_PER_ZONE = 10;
const DEDUPE_MS = 90_000;

let runs = loadRuns();
let current = null;
let lastSeen = null;
let persist = true;

function loadRuns() {
  try {
    const list = JSON.parse(fs.readFileSync(RUNS_FILE, 'utf8'));
    return Array.isArray(list) ? list.filter(isValidRun).slice(-RUNS_KEPT) : [];
  } catch {
    return [];
  }
}

function isValidRun(run) {
  return run && Number.isFinite(run.zone) && Number.isFinite(run.wave) && Number.isFinite(run.at);
}

function saveRuns() {
  if (!persist) return;
  try {
    fs.mkdirSync(new URL('./', RUNS_FILE), { recursive: true });
    fs.writeFileSync(RUNS_FILE, JSON.stringify(runs, null, 2));
  } catch (error) {
    console.warn(`[Runs] Não consegui salvar data/ultimas-runs.json: ${error.message}`);
  }
}

function toProgress(zone, wave) {
  const z = Math.trunc(Number(zone));
  const w = Math.trunc(Number(wave));
  if (!Number.isFinite(z) || !Number.isFinite(w) || z < 1 || w < 1 || w > WAVES_PER_ZONE) return null;
  return { zone: z, wave: w, value: Math.round((z + w / 10) * 10) / 10 };
}

const rank = (p) => p.zone * WAVES_PER_ZONE + p.wave;

function recordRun(progress, at, source) {
  const last = runs.at(-1);
  if (last && at - last.at < DEDUPE_MS) return false;
  runs.push({ at, zone: progress.zone, wave: progress.wave, value: progress.value, source });
  runs = runs.slice(-RUNS_KEPT);
  saveRuns();
  console.log(`[Runs] Run terminou em ${progress.zone}-${progress.wave} (${progress.value}).`);
  return true;
}

// Corpo do POST /api/overlay/<canal>/report que o overlay envia ao fim de cada onda.
export function trackRunReport(body, at = Date.now()) {
  if (!body || body.cleared !== false) return false;
  const progress = toProgress(body.zone, body.wave);
  if (!progress) return false;
  lastSeen = null;
  return recordRun(progress, at, 'report');
}

// Estado do canal capturado de GET /api/overlay/<canal>/state.
export function trackRunState(state, at = Date.now()) {
  const channel = state?.channel;
  const progress = channel && toProgress(channel.zone, channel.wave);
  if (!progress) return false;
  current = progress;
  if (state.raid || state.live === false) return false;
  const previous = lastSeen;
  lastSeen = progress;
  if (!previous || rank(progress) >= rank(previous)) return false;
  return recordRun(previous, at, 'state');
}

export function runsData() {
  return { runs: runs.slice(-RUNS_SHOWN), current };
}

// Sem runs salvas, começa pelo histórico público do canal (o mesmo da página
// riftstream.com.br/canal/twitch/<canal>): GET <api>/api/ranking/channel/<canal>
// devolve { runs: [{ at, zone, wave, waves }] }, da mais nova para a mais antiga.
const SEED_RETRY_MS = 5 * 60_000;
let seedTriedAt = 0;
let seeding = null;

// A API manda a data sem fuso ("2026-12-13T15:52:33.25"); vem em UTC.
function parseApiDate(value) {
  if (typeof value !== 'string') return NaN;
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);
}

export function rankingRunsToList(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((run) => {
      const progress = toProgress(run?.zone, run?.wave);
      const at = parseApiDate(run?.at);
      return progress && Number.isFinite(at)
        ? { at, zone: progress.zone, wave: progress.wave, value: progress.value, source: 'ranking' }
        : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.at - b.at)
    .slice(-RUNS_KEPT);
}

export function seedRunsIfEmpty(apiUrl, channel, now = Date.now()) {
  if (runs.length || seeding || !apiUrl || !channel || now - seedTriedAt < SEED_RETRY_MS) return seeding;
  seedTriedAt = now;
  const url = `${apiUrl}/api/ranking/channel/${encodeURIComponent(channel)}`;
  seeding = fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then((body) => {
      const list = rankingRunsToList(body?.runs);
      if (!list.length || runs.length) return false;
      runs = list;
      saveRuns();
      console.log(`[Runs] Histórico inicial carregado do RiftStream: ${list.length} runs.`);
      return true;
    })
    .catch((error) => {
      console.warn(`[Runs] Não consegui buscar o histórico de runs do canal: ${error.message}`);
      return false;
    })
    .finally(() => { seeding = null; });
  return seeding;
}

export function resetRunTrackerForTests(list = []) {
  persist = false;
  runs = list;
  current = null;
  lastSeen = null;
  seedTriedAt = 0;
  seeding = null;
}
