import { FAQ_TOPICS } from '../config/chatFaq.js';

// Caracteres invisíveis que 7TV/Chatterino colam na mensagem (anti-duplicata, zero-width etc.).
const INVISIBLE = /[͏​-‏⁠-⁤﻿\u{E0000}-\u{E007F}]/gu;
// Jeito de pergunta: tem "?", começa com palavra interrogativa ou traz uma expressão típica de dúvida.
const QUESTION_START = /^(como|oq|oque|o que|qual|quais|onde|quando|pq|por ?que|pra que|para que|cade|tem como|alguem sabe|quem sabe|me explica|explica|da pra|e pra|eh pra)\b/;
const QUESTION_ANYWHERE = /\b(como (funciona|faz|faco|usa|uso|joga|entra|entro|pega|pego|consigo|ganha|ganho|abre|abro|sobe|subo)|o que (e|eh|faz|significa)|pra que serve|para que serve|nao entendi|alguem sabe)\b/;

/** Minúsculas, sem acento, sem caracteres invisíveis e sem as menções "@fulano" do começo. */
export function normalize(text) {
  return String(text)
    .replace(INVISIBLE, '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/^(@\S+\s+)+/, '');
}

export function isQuestion(normalized) {
  return normalized.includes('?') || QUESTION_START.test(normalized) || QUESTION_ANYWHERE.test(normalized);
}

/** Assunto da pergunta, ou null se a mensagem não é pergunta ou não é sobre o jogo/comandos. */
export function findTopic(text, ctx, topics = FAQ_TOPICS) {
  const normalized = normalize(text);
  // Comandos ("!duelo", "$jogar") são tratados por quem cuida deles, não aqui.
  if (!normalized || /^[!$]/.test(normalized) || !isQuestion(normalized)) return null;
  return topics.find((topic) => topic.match(ctx).test(normalized)) ?? null;
}

/**
 * Responde no chat perguntas sobre o jogo e os comandos (ver config/chatFaq.js).
 * Para não virar spam: uma resposta a cada `globalCooldownMs`, o mesmo assunto só depois de
 * `topicCooldownMs` (quem perguntou logo depois já vê a resposta anterior no chat) e cada pessoa
 * recebe no máximo uma resposta a cada `userCooldownMs`.
 * Retorna true quando respondeu.
 */
export function createChatFaq({
  send, ctx, ignore = () => false, topics = FAQ_TOPICS,
  globalCooldownMs = 15000, topicCooldownMs = 180000, userCooldownMs = 60000,
  attempts = 3, retryMs = 2000,
  now = Date.now, log = console, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  let lastAny = -Infinity;
  const lastTopic = new Map();
  const lastUser = new Map();

  return async function answer({ nick, displayName, text }) {
    if (ignore(nick)) return false;
    const topic = findTopic(text, ctx, topics);
    if (!topic) return false;
    const who = String(nick).toLowerCase();
    const at = now();
    const wait = [
      [at - lastAny < globalCooldownMs, 'resposta recente'],
      [at - (lastTopic.get(topic.id) ?? -Infinity) < topicCooldownMs, 'assunto respondido há pouco'],
      [at - (lastUser.get(who) ?? -Infinity) < userCooldownMs, 'pessoa respondida há pouco'],
    ].find(([blocked]) => blocked);
    if (wait) {
      log.log(`[FAQ] ${nick} perguntou sobre "${topic.id}"; não respondido (${wait[1]}).`);
      return false;
    }
    // Marca antes de enviar: outra pergunta igual durante o envio não dispara outra resposta.
    const previous = [lastAny, lastTopic.get(topic.id), lastUser.get(who)];
    lastAny = at;
    lastTopic.set(topic.id, at);
    lastUser.set(who, at);
    const reply = `@${displayName || nick} ${topic.answer(ctx)}`.slice(0, 500);
    // A conexão com o chat da Twitch às vezes demora ou cai: tenta de novo algumas vezes.
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        await send(reply);
        log.log(`[FAQ] Respondido ${nick} sobre "${topic.id}"${attempt > 1 ? ` (tentativa ${attempt})` : ''}: ${text}`);
        return true;
      } catch (error) {
        log.warn(`[FAQ] Tentativa ${attempt} de ${attempts} de responder ${nick} falhou: ${error?.message ?? error}`);
        // Recusa da Twitch (slow mode, ban...) não melhora tentando de novo.
        if (error?.twitchId || attempt === attempts) break;
        await sleep(retryMs);
      }
    }
    // Não enviou: desfaz as esperas para a próxima pergunta poder ser respondida.
    lastAny = previous[0];
    if (previous[1] === undefined) lastTopic.delete(topic.id); else lastTopic.set(topic.id, previous[1]);
    if (previous[2] === undefined) lastUser.delete(who); else lastUser.set(who, previous[2]);
    return false;
  };
}
