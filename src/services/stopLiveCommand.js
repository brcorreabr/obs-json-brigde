// "!stoplive": encerra a transmissão no OBS. Só a conta do streamer (login de TWITCH_CANAL
// com o selo broadcaster, que a Twitch põe na mensagem e ninguém mais consegue ter) pode usar.
const COMANDO = /^!stoplive$/i;
// Caracteres invisíveis que 7TV/Chatterino colam na mensagem (anti-duplicata, zero-width etc.).
const INVISIVEIS = /[͏​-‏⁠-⁤﻿\u{E0000}-\u{E007F}]/gu;

export function isStopLive(text) {
  const tokens = String(text).replace(INVISIVEIS, '').trim().split(/\s+/);
  while (tokens.length && tokens[0].startsWith('@')) tokens.shift();
  return COMANDO.test(tokens[0] ?? '');
}

/**
 * Cria o tratador de `!stoplive`. `owner` é o login autorizado; `stopStream()` encerra a
 * transmissão e devolve false se ela já não estava no ar; `send(texto)` responde no chat.
 * Retorna true quando a mensagem era este comando.
 */
export function createStopLiveCommand({ owner, stopStream, send, log = console }) {
  const dono = String(owner).toLowerCase();
  let parando = false;

  return async function handleStopLive({ nick, displayName, text, badges = [] }) {
    if (!isStopLive(text)) return false;
    if (String(nick).toLowerCase() !== dono || !badges.includes('broadcaster')) {
      log.log(`[Stoplive] ${nick} tentou !stoplive sem permissão (ignorado).`);
      return true;
    }
    if (parando) return true;
    parando = true;
    const quem = `@${displayName || nick}`;
    try {
      const estavaNoAr = await stopStream();
      if (estavaNoAr) {
        log.log(`[Stoplive] Transmissão encerrada no OBS por ${nick}.`);
        await send(`${quem} encerrando a transmissão. Valeu por assistir!`).catch(() => {});
      } else {
        log.log(`[Stoplive] Pedido por ${nick}, mas o OBS não estava transmitindo.`);
        await send(`${quem} o OBS não está transmitindo agora.`).catch(() => {});
      }
    } catch (error) {
      log.error(`[Stoplive] Não foi possível encerrar a transmissão: ${error.message}`);
      await send(`${quem} não consegui encerrar a transmissão no OBS (${error.message}).`).catch(() => {});
    } finally {
      parando = false;
    }
    return true;
  };
}
