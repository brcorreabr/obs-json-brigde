import { readFile } from 'node:fs/promises';

// "!reiniciar": só o streamer (selo broadcaster). Pede ao supervisor para reiniciar a bridge
// (o mesmo que o botão do admin); sem supervisor, encerra o processo para o pm2 subir de novo.
const COMANDO = /^!reiniciar$/i;
// Caracteres invisíveis que 7TV/Chatterino colam na mensagem (anti-duplicata, zero-width etc.).
const INVISIVEIS = /[͏​-‏⁠-⁤﻿\u{E0000}-\u{E007F}]/gu;
const RAIDS_FILE = new URL('../../data/raids-historico.json', import.meta.url);

export function isReiniciar(text) {
  const tokens = String(text).replace(INVISIVEIS, '').trim().split(/\s+/);
  while (tokens.length && tokens[0].startsWith('@')) tokens.shift();
  return COMANDO.test(tokens[0] ?? '');
}

// Raid capturada cujo "$raid" ainda não saiu: reiniciar agora pode perder (ou repetir) a entrada.
async function raidPendente(raidsFile) {
  try {
    const lista = JSON.parse(await readFile(raidsFile, 'utf8'));
    return Array.isArray(lista) && lista.some((r) => r?.status === 'lendo' && !r.sentAt);
  } catch {
    return false;
  }
}

/**
 * Cria o tratador de `!reiniciar`. `send(texto)` responde no chat; `reiniciar()` dispara o
 * reinício (padrão: IPC para o supervisor ou, sem ele, process.exit para o pm2).
 * Retorna true quando a mensagem era este comando.
 */
export function createReiniciarCommand({ send, reiniciar = pedirReinicio, raidsFile = RAIDS_FILE, log = console }) {
  let pedido = false;

  return async function handleReiniciar({ nick, displayName, text, badges = [] }) {
    if (!isReiniciar(text)) return false;
    if (!badges.includes('broadcaster')) {
      log.log(`[Reiniciar] ${nick} tentou !reiniciar sem ser o streamer (ignorado).`);
      return true;
    }
    if (pedido) return true;
    if (await raidPendente(raidsFile)) {
      await send(`@${displayName || nick} tem uma raid capturada esperando o $raid; mande de novo depois que ela entrar.`).catch(() => {});
      log.log('[Reiniciar] Recusado: raid capturada com $raid pendente.');
      return true;
    }
    pedido = true;
    log.log(`[Reiniciar] Pedido por ${nick} no chat.`);
    await send(`@${displayName || nick} reiniciando os serviços, volto em alguns segundos…`).catch(() => {});
    // Pequena folga para a mensagem sair antes de o processo encerrar.
    setTimeout(() => reiniciar(), 1500);
    return true;
  };
}

function pedirReinicio() {
  if (process.send && process.connected) process.send({ type: 'restart' });
  else process.exit(0);
}
