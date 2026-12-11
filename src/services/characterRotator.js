import { config } from '../config/env.js';
import { fetchRiftProfile, getTopRiftPlayers } from './jsonService.js';
import { obsService } from './obsService.js';
import { abbreviateNumber } from '../utils/format.js';
import { setBridgeCharacter } from './riftProxy.js';
import { getPlayer, savePlayer } from './playerStore.js';

let rotateTimer = null;
let lastLogin = '';

function nextPlayer(players) {
  const index = players.findIndex((p) => p.name.toLowerCase() === lastLogin);
  return players[(index + 1) % players.length];
}

function cssString(text) {
  const clean = String(text).replace(/[\u0000-\u001f\u007f]/g, ' ');
  return `"${clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

const formatNumber = (value, maxDecimals = 2) => abbreviateNumber(value, maxDecimals);

const CLASS_COLORS = { warrior: '#ff4a4a', archer: '#4ade5a', cleric: '#ffd84a' };

export function buildCharacterText({ name, cls, fc, level, stats = {} }) {
  const crit = Number.isFinite(Number(stats.crit)) ? `${Number(stats.crit).toFixed(1)}%` : '?';
  return {
    name: String(name),
    color: CLASS_COLORS[cls] ?? '#fff',
    sub: `FC: ${formatNumber(fc, 0)}  Nível ${level ?? '?'}`,
    lines: [
      `HP: ${formatNumber(stats.maxHp, 0)}   ATK: ${formatNumber(stats.atk, 1)}`,
      `DEF: ${formatNumber(stats.def, 1)}   AGI: ${formatNumber(stats.aspd)}`,
      `CRIT: ${crit}`,
    ],
  };
}

export function buildCharacterCss({ name, cls, fc, level, stats = {} }) {
  const fcText = formatNumber(fc, 0);
  const crit = Number.isFinite(Number(stats.crit)) ? `${Number(stats.crit).toFixed(1)}%` : '?';
  const line1 = `HP: ${formatNumber(stats.maxHp, 0)}   ATK: ${formatNumber(stats.atk, 1)}`;
  const line2 = `DEF: ${formatNumber(stats.def, 1)}   AGI: ${formatNumber(stats.aspd)}`;
  const line3 = `CRIT: ${crit}`;

  return [
    `body::before { content: ${cssString(name)}; color: ${CLASS_COLORS[cls] ?? '#fff'}; }`,
    `body::after { content: ${cssString(`FC: ${fcText}  Nível ${level ?? '?'}`)}; }`,
    `html::after { content: ${cssString(line1)} "\\A " ${cssString(line2)} "\\A " ${cssString(line3)}; }`,
  ].join('\n');
}

async function rotate() {
  const source = config.obs.characterSource;
  try {
    const players = getTopRiftPlayers(source.topCount);
    if (players.length > 0) {
      const player = nextPlayer(players);
      const login = player.name.toLowerCase();
      const profile = await fetchRiftProfile(login);
      const saved = getPlayer(login);
      const info = {
        name: profile?.displayName || player.name,
        cls: profile?.cls ?? player.cls ?? saved?.cls,
        fc: profile?.power ?? saved?.fc,
        level: profile?.level ?? player.level ?? saved?.level,
        stats: profile?.stats ?? player.stats ?? saved?.stats,
      };
      savePlayer(login, info);

      let shown = true;
      if (source.bridgeUrl) setBridgeCharacter({ login, ...buildCharacterText(info) });
      else shown = await obsService.showCharacter(login, buildCharacterCss(info));

      if (shown) {
        if (login !== lastLogin) {
          const position = players.indexOf(player) + 1;
          console.log(`[Personagem] ${position}º de ${players.length}: ${player.name} (nível ${player.level ?? '?'})`);
        }
        lastLogin = login;
      }
    }
  } catch (error) {
    console.error(`[Personagem] Erro no rodízio: ${error.message}`);
  } finally {
    rotateTimer = setTimeout(rotate, source.interval);
  }
}

export function startCharacterRotation() {
  if (!config.obs.characterSource || rotateTimer) return;
  rotateTimer = setTimeout(rotate, 1000);
}

export function stopCharacterRotation() {
  clearTimeout(rotateTimer);
  rotateTimer = null;
}
