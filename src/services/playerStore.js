import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import Datastore from '@seald-io/nedb';

const DATA_DIR = new URL('../../data/', import.meta.url);
const DB_FILE = fileURLToPath(new URL('players.db', DATA_DIR));
const LEGACY_FORGES_FILE = new URL('forjas-por-player.json', DATA_DIR);
const COMPACT_EVERY_MS = 10 * 60 * 1000;

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Datastore({ filename: DB_FILE });
const cache = new Map();

const keyOf = (login) => String(login ?? '').trim().toLowerCase();

export const playerStoreReady = (async () => {
  try {
    await db.loadDatabaseAsync();
    db.setAutocompactionInterval(COMPACT_EVERY_MS);
    for (const doc of await db.findAsync({})) cache.set(doc._id, doc);
    if (cache.size === 0) await importLegacyForges();
    console.log(`[Players DB] ${cache.size} jogador(es) carregado(s).`);
  } catch (error) {
    console.error(`[Players DB] Falha ao abrir o banco: ${error.message}`);
  }
})();

async function importLegacyForges() {
  let legacy;
  try {
    legacy = JSON.parse(fs.readFileSync(LEGACY_FORGES_FILE, 'utf8'));
  } catch {
    return;
  }
  for (const [login, forge] of Object.entries(legacy)) await savePlayer(login, { forge });
}

export function getPlayer(login) {
  return cache.get(keyOf(login)) ?? null;
}

export function listPlayers() {
  return [...cache.values()];
}

export async function savePlayer(login, fields) {
  const _id = keyOf(login);
  if (!_id) return;
  const updatedAt = Date.now();
  cache.set(_id, { ...cache.get(_id), ...fields, _id, updatedAt });
  try {
    await db.updateAsync({ _id }, { $set: { ...fields, updatedAt } }, { upsert: true });
  } catch (error) {
    console.warn(`[Players DB] Não consegui salvar "${_id}": ${error.message}`);
  }
}
