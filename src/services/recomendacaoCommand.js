import { gerarRecomendacao, PerfilNaoEncontrado } from './recomendacao.js';

// Aceita "!recomendacao", "!recomendação" (com/sem acento) e o alias "!ficha".
const COMANDO = /^!(recomenda[cç][aã]o|ficha)$/i;
// Selos da Twitch que podem usar o comando: streamer, mods, VIPs e subs (founder = sub fundador).
const SELOS_PERMITIDOS = new Set(['broadcaster', 'moderator', 'lead_moderator', 'vip', 'subscriber', 'founder']);
const AVISO_INTERVALO_MS = 5 * 60 * 1000;
const LOGIN = /^@?([a-z0-9_]{2,25})$/i;
// Caracteres invisíveis que 7TV/Chatterino colam na mensagem (anti-duplicata, zero-width etc.).
const INVISIVEIS = /[͏​-‏⁠-⁤﻿\u{E0000}-\u{E007F}]/gu;

/** Extrai o player de "!recomendacao player", "!recomendacao @player," ou de uma resposta
 *  ("@fulano !recomendacao @player"); null se a mensagem não for o comando. */
export function parseRecomendacao(text) {
  const tokens = String(text).replace(INVISIVEIS, '').trim().split(/\s+/);
  while (tokens.length && tokens[0].startsWith('@')) tokens.shift();
  if (!COMANDO.test(tokens[0] ?? '')) return null;
  const alvo = (tokens[1] ?? '').replace(/^[^@a-z0-9_]+|[^a-z0-9_]+$/gi, '');
  return { player: alvo.match(LOGIN)?.[1]?.toLowerCase() ?? null };
}

/**
 * Cria o tratador de `!recomendacao <player>` (alias `!ficha`): disparam o streamer, mods, VIPs,
 * subs e as contas extras em `permitidos`; sem player, usa quem mandou a mensagem;
 * gera/atualiza a página no Telegraph e responde no chat via `send(texto)`.
 * Retorna true quando a mensagem era este comando (para o despachante não repassar).
 */
export function createRecomendacaoCommand({ permitidos, send, apiUrl, log = console }) {
  const contas = new Set(permitidos.map((c) => c.toLowerCase()));
  const emAndamento = new Set();
  const avisados = new Map(); // nick -> quando recebeu o aviso de sem permissão

  return async function handleRecomendacao({ nick, displayName, text, badges = [] }) {
    const parsed = parseRecomendacao(text);
    if (!parsed) return false;
    const autorizado = contas.has(String(nick).toLowerCase()) || badges.some((selo) => SELOS_PERMITIDOS.has(selo));
    if (!autorizado) {
      // Avisa no máximo 1x a cada AVISO_INTERVALO_MS por pessoa, para o bot não virar spam.
      const agora = Date.now();
      if (agora - (avisados.get(nick) ?? 0) >= AVISO_INTERVALO_MS) {
        avisados.set(nick, agora);
        await send(`@${displayName || nick} a ficha de recomendação é exclusiva para subs, VIPs e mods do canal.`).catch(() => {});
        log.log(`[Recomendação] ${nick} sem permissão (avisado).`);
      }
      return true;
    }
    // Sem player (ou com um nome inválido): a ficha é de quem mandou a mensagem.
    const player = parsed.player ?? String(nick).toLowerCase();
    if (!player || emAndamento.has(player)) return true;

    emAndamento.add(player);
    const inicio = Date.now();
    // Aviso imediato: a ficha leva alguns segundos para ficar pronta.
    send(`@${displayName || nick} gerando sua ficha de recomendação, aguarde…`).catch(() => {});
    try {
      const r = await gerarRecomendacao(player, { apiUrl });
      await send(`${r.nome || player} aqui está sua ficha de recomendação: ${r.url}`);
      if (r.setsDesconhecidos?.length) log.warn(`[Recomendação] ${player} usa set fora da base (${r.setsDesconhecidos.join(', ')}): rode npm run itens:baixar.`);
      log.log(`[Recomendação] ${player}: ${r.url} (${r.criada ? 'criada' : 'atualizada'}; análise ${r.tempos.analise}ms, imagens ${r.tempos.imagens}ms${r.tempos.detalheImagens ? ` [desenho ${r.tempos.detalheImagens.render}ms, upload ${r.tempos.detalheImagens.upload}ms, ${r.tempos.detalheImagens.novas} novas/${r.tempos.detalheImagens.cache} em cache]` : ""}, publicação ${r.tempos.publicacao}ms, total até o chat ${Date.now() - inicio}ms)`);
    } catch (error) {
      if (error instanceof PerfilNaoEncontrado) {
        log.warn(`[Recomendação] Jogador não encontrado: ${player}`);
        await send(`${player} não foi encontrado no RiftStream.`).catch(() => {});
      } else {
        log.error(`[Recomendação] Falha para ${player}: ${error.message}`);
        // Sem isso o player só recebe o "aguarde…" e nunca uma resposta.
        await send(`@${displayName || nick} não consegui gerar a ficha de ${player} agora, tente de novo em alguns minutos.`).catch(() => {});
      }
    } finally {
      emAndamento.delete(player);
    }
    return true;
  };
}
