import './config/logTime.js';
import { config, maskUrl } from './config/env.js';
import { fetchOverlayData } from './services/jsonService.js';
import { obsService } from './services/obsService.js';
import { startRiftProxy, pushForgeEvent, pushDropEvent } from './services/riftProxy.js';
import { startTwitchChat, stopTwitchChat } from './services/twitchChat.js';
import { startAutoChat, stopAutoChat, sendFromFirstAccount, sendFromAccount, isAutoAccount, sendJogarNow } from './services/autoChat.js';
import { createWelcomer } from './services/welcomeChat.js';
import { createAliveNotifier } from './services/aliveNotice.js';
import { fetchRiftPlayersNow } from './services/jsonService.js';
import { startDiscordRaid, stopDiscordRaid } from './services/discordRaid.js';
import { startDiscordNotifications, stopDiscordNotifications } from './services/discordNotifications.js';
import { startRaidPending } from './services/raidPending.js';
import { startRaidWatch, stopRaidWatch } from './services/raidWatch.js';
import { startChatPanel, flushChatHistory } from './services/chatPanel.js';
import { startSpotify, stopSpotify } from './services/spotifyService.js';
import { startCharacterRotation, stopCharacterRotation } from './services/characterRotator.js';
import { startDuels, stopDuels, handleDuelCommand, startAutoDuels } from './services/duelService.js';
import { createRecomendacaoCommand } from './services/recomendacaoCommand.js';
import { createReiniciarCommand } from './services/reiniciarCommand.js';
import { createChatFaq } from './services/chatFaq.js';
import { createStopLiveCommand } from './services/stopLiveCommand.js';

let pollTimer = null;

async function pollCycle() {
  try {
    const data = await fetchOverlayData();
    if (data) {
      await obsService.syncData(data);
    }
  } catch (error) {
    console.error(`[Bridge] Erro inesperado no ciclo: ${error.message}`);
  } finally {
    pollTimer = setTimeout(pollCycle, config.polling.interval);
  }
}

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nRecebido ${signal}. Encerrando...`);
  clearTimeout(pollTimer);
  stopCharacterRotation();
  stopDuels();
  stopTwitchChat();
  flushChatHistory();
  stopAutoChat();
  stopSpotify();
  stopDiscordRaid();
  stopDiscordNotifications();
  stopRaidWatch();
  try {
    await obsService.disconnect();
  } finally {
    process.exit(0);
  }
}

async function bootstrap() {
  console.log('Iniciando OBS JSON Bridge...');
  console.log(`   OBS: ${config.obs.url} | JSON: ${maskUrl(config.polling.url)}${config.riftProxy ? ' (RiftStream via proxy)' : config.riftstream ? ' (RiftStream)' : ''} | intervalo: ${config.polling.interval}ms`);

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  // Rodando sob o supervisor (npm start): ele pede o encerramento por IPC ao
  // aplicar mudanças do admin, e se o supervisor morrer a bridge sai junto.
  if (process.send) {
    process.on('message', (message) => { if (message?.type === 'shutdown') shutdown('admin'); });
    // Botão "Mandar $jogar" do admin.
    process.on('message', async (message) => {
      if (message?.type !== 'jogarNow') return;
      const reply = (body) => process.connected && process.send({ type: 'raidActionResult', reqId: message.reqId, ...body });
      try { reply({ ok: true, ...(await sendJogarNow()) }); }
      catch (error) { reply({ ok: false, error: error.message }); }
    });
    process.on('disconnect', () => shutdown('supervisor desconectado'));
    startRaidPending().catch((error) => console.warn(`[Raids pendentes] Falha ao iniciar: ${error.message}`));
    startChatPanel();
    startRaidWatch().catch((error) => console.warn(`[Raid externa] Falha ao iniciar: ${error.message}`));
  }
  process.on('unhandledRejection', (reason) => console.error(`[Bridge] Promise rejeitada sem tratamento: ${reason?.stack ?? reason}`));
  process.on('uncaughtException', (error) => console.error(`[Bridge] Exceção não capturada: ${error?.stack ?? error}`));

  if (config.riftProxy) {
    try {
      await startRiftProxy();
    } catch (error) {
      console.error(`[Proxy] Não foi possível abrir a porta ${config.riftProxy.port}: ${error.message}`);
      process.exit(1);
    }
  }

  await obsService.connect();

  pollCycle();

  startCharacterRotation();

  if (config.riftProxy) startDuels();
  if (config.autoDuel) startAutoDuels((text) => sendFromAccount(config.autoDuel.account, text), config.autoDuel.intervalMs);

  const welcome = config.welcomeChat
    ? createWelcomer({ ...config.welcomeChat, send: sendFromFirstAccount })
    : null;
  const ownAliveAccounts = new Set(
    [config.aliveNotice?.account, ...(config.raidWatch?.jogar?.accounts ?? [])]
      .filter(Boolean).map((login) => String(login).toLowerCase()),
  );
  const aliveNotice = config.aliveNotice
    ? createAliveNotifier({
        ...config.aliveNotice,
        send: (text) => sendFromAccount(config.aliveNotice.account, text),
        fetchPlayersNow: () => fetchRiftPlayersNow(config.twitchChat.channel),
        // Nossas contas (auto-chat, a que avisa e as do $jogar de raid) nunca recebem o aviso.
        isOwnAccount: (nick) => isAutoAccount(nick) || ownAliveAccounts.has(String(nick).toLowerCase()),
      })
    : null;
  const recomendacao = config.recomendacao && config.autoChat
    ? createRecomendacaoCommand({
        permitidos: config.recomendacao.contas,
        send: (text) => sendFromAccount(config.recomendacao.conta, text),
        apiUrl: config.riftstream?.apiUrl,
      })
    : null;
  // !reiniciar (só o streamer): reinicia a bridge pelo supervisor.
  const reiniciar = createReiniciarCommand({
    send: (text) => sendFromAccount(config.recomendacao?.conta, text),
  });
  // !stoplive (só a conta do streamer): encerra a transmissão no OBS.
  const stopLive = createStopLiveCommand({
    owner: config.twitchChat?.channel,
    stopStream: () => obsService.stopStream(),
    send: (text) => sendFromAccount(config.recomendacao?.conta, text),
  });
  const duel = config.riftProxy ? handleDuelCommand : null;
  const onCommand = async (msg) => {
        if (await stopLive(msg)) return;
        if (await reiniciar(msg)) return;
        if (recomendacao && await recomendacao(msg)) return;
        if (duel) await duel(msg);
      };
  // Perguntas sobre o jogo/comandos no chat: a conta de FAQ_CHAT_CONTA (padrão botchedaro) responde.
  const faq = config.chatFaq
    ? createChatFaq({
        ...config.chatFaq,
        send: (text) => sendFromAccount(config.chatFaq.account, text),
        ctx: { duelCommand: config.tuning.duel.command, duelPerUser: config.tuning.duel.perUserMax },
        // Não responde a própria conta que responde nem as nossas contas automáticas,
        // exceto o streamer (a conta dele também é automática, mas só manda "$jogar").
        ignore: (nick) => {
          const login = String(nick).toLowerCase();
          if (login === config.twitchChat.channel) return false;
          return login === config.chatFaq.account || isAutoAccount(login);
        },
      })
    : null;
  startTwitchChat(pushForgeEvent, onCommand, pushDropEvent, welcome, aliveNotice, faq);

  startAutoChat();
  startSpotify();
  startDiscordRaid();
  startDiscordNotifications();
}

bootstrap();
