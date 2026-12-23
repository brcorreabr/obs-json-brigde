// Quando alguém manda $jogar, guarda a hora da mensagem e confere na API do RiftStream
// (lista "now" do canal) se a pessoa entrou no jogo. Se não aparecer, tenta de novo
// `retries` vezes (a cada retryMs). Se ainda não apareceu, espera completar minWaitMs
// desde a mensagem, confere uma última vez e só então a conta secundária avisa no chat.
// Com o jogo offline, ou se a API não respondeu, não avisa. Cada pessoa recebe o aviso
// no máximo uma vez por intervalo (cooldownMs), para não virar spam.
export function createAliveNotifier({
  message, cooldownMs, minWaitMs = 15000, retries = 3, retryMs = 3000, send, fetchPlayersNow,
  isOwnAccount = () => false, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)), log = console,
}) {
  const lastSentTo = new Map();
  const pending = new Set();

  // Uma consulta: true = está no jogo, false = jogo no ar e não está,
  // 'offline' = jogo fora do ar, null = API falhou.
  async function check(key, nick) {
    try {
      const { online, players } = await fetchPlayersNow();
      if (!online) return 'offline';
      return players.has(key);
    } catch (error) {
      log.warn(`[Vivo] Não foi possível consultar a API para ${nick}: ${error?.message ?? error}`);
      return null;
    }
  }

  return async function notifyIfNotAlive({ nick }) {
    if (isOwnAccount(nick)) return false;
    const key = String(nick).toLowerCase();
    // Vários $jogar seguidos da mesma pessoa: uma checagem só.
    if (pending.has(key)) return false;
    pending.add(key);

    const sentAt = now();
    let lastAnswer = null;
    try {
      // 1 consulta + `retries` novas tentativas, espaçadas por retryMs.
      for (let attempt = 0; attempt <= retries; attempt++) {
        await wait(retryMs);
        const result = await check(key, nick);
        if (result === true || result === 'offline') return false;
        if (result !== null) lastAnswer = result;
      }
      // Ainda não apareceu: completa minWaitMs desde a mensagem e confere uma última vez.
      const left = minWaitMs - (now() - sentAt);
      if (left > 0) {
        await wait(left);
        const result = await check(key, nick);
        if (result === true || result === 'offline') return false;
        if (result !== null) lastAnswer = result;
      }
    } finally {
      pending.delete(key);
    }
    // Nenhuma resposta da API: sem certeza de que a pessoa não entrou.
    if (lastAnswer !== false) return false;

    const at = now();
    const last = lastSentTo.get(key) ?? -Infinity;
    if (at - last < cooldownMs) {
      log.log(`[Vivo] ${nick} ainda não apareceu no jogo; aviso já enviado há pouco.`);
      return false;
    }
    // Marca antes de enviar: outro $jogar durante o envio não dispara um segundo aviso.
    lastSentTo.set(key, at);
    for (const [name, time] of lastSentTo) if (at - time >= cooldownMs) lastSentTo.delete(name);

    try {
      const { login, channel } = await send(message.replaceAll('{nick}', nick));
      const secs = Math.round((at - sentAt) / 1000);
      log.log(`[Vivo] ${nick} mandou $jogar e não apareceu na lista do RiftStream em ${secs}s; ${login} avisou em #${channel}.`);
      return true;
    } catch (error) {
      lastSentTo.delete(key);
      log.warn(`[Vivo] Não foi possível avisar ${nick}: ${error?.message ?? error}`);
      return false;
    }
  };
}
