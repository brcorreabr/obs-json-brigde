// Boas-vindas para quem manda a primeira mensagem no chat. Se várias pessoas
// chegarem perto uma da outra, a mensagem sai uma vez só por intervalo (cooldownMs).
export function createWelcomer({ message, cooldownMs, send, now = Date.now, log = console }) {
  let lastSent = -Infinity;

  return async function welcome({ nick }) {
    const at = now();
    if (at - lastSent < cooldownMs) {
      const left = Math.ceil((cooldownMs - (at - lastSent)) / 60000);
      log.log(`[Boas-vindas] ${nick} chegou agora; mensagem já enviada há pouco (próxima liberada em ~${left} min).`);
      return false;
    }
    // Marca antes de enviar: quem chegar enquanto o envio está em andamento não dispara outro.
    lastSent = at;
    try {
      const { login, channel } = await send(message);
      log.log(`[Boas-vindas] ${nick} mandou a primeira mensagem; ${login} enviou as boas-vindas em #${channel}.`);
      return true;
    } catch (error) {
      log.warn(`[Boas-vindas] Não foi possível enviar para ${nick}: ${error?.message ?? error}`);
      return false;
    }
  };
}
