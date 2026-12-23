// Modo offstream: só o "$jogar" automático (em OFFSTREAM_CANAL, ou TWITCH_CANAL) e a leitura do
// Discord (notificações + janela, entrada em raids e $jogar depois da raid), mais a leitura do chat
// do seu canal para o !recomendacao (e o painel de chat do admin). Sem OBS, polling, proxy do
// overlay, duelos, Spotify ou boas-vindas.
// Uso: npm run offstream (com admin próprio) ou node src/offstream.js (sem admin).
import './config/logTime.js';
process.env.BRIDGE_MODO = 'offstream';

const { config } = await import('./config/env.js');
const { startAutoChat, stopAutoChat, sendFromAccount, sendJogarNow } = await import('./services/autoChat.js');
const { startTwitchChat, stopTwitchChat } = await import('./services/twitchChat.js');
const { createRecomendacaoCommand } = await import('./services/recomendacaoCommand.js');
const { createReiniciarCommand } = await import('./services/reiniciarCommand.js');
const { startDiscordNotifications, stopDiscordNotifications } = await import('./services/discordNotifications.js');
const { startRaidPending } = await import('./services/raidPending.js');
const { startRaidWatch, stopRaidWatch } = await import('./services/raidWatch.js');
const { startChatPanel, flushChatHistory } = await import('./services/chatPanel.js');

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nRecebido ${signal}. Encerrando offstream...`);
  stopTwitchChat();
  stopAutoChat();
  stopDiscordNotifications();
  stopRaidWatch();
  flushChatHistory();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => console.error(`[Offstream] Promise rejeitada sem tratamento: ${reason?.stack ?? reason}`));
process.on('uncaughtException', (error) => console.error(`[Offstream] Exceção não capturada: ${error?.stack ?? error}`));

console.log('Iniciando modo offstream (sem OBS/overlay)...');
if (!config.autoChat) console.warn('[Offstream] TWITCH_AUTO_TOKENS vazio: sem $jogar automático.');
if (!config.discordNotifications) console.warn('[Offstream] Leitura do Discord desligada no .env.');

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

// Leitor do chat do seu canal: só o !recomendacao (forjas/drops não vão a lugar nenhum sem overlay).
const recomendacao = config.recomendacao && config.autoChat
  ? createRecomendacaoCommand({
      permitidos: config.recomendacao.contas,
      send: (text) => sendFromAccount(config.recomendacao.conta, text),
      apiUrl: config.riftstream?.apiUrl,
    })
  : null;
if (!recomendacao) console.warn('[Offstream] !recomendacao desligado (precisa de TWITCH_CANAL e TWITCH_AUTO_TOKENS).');
// !reiniciar (só o streamer): reinicia o offstream pelo supervisor.
const reiniciar = createReiniciarCommand({ send: (text) => sendFromAccount(config.recomendacao?.conta, text) });
startTwitchChat(null, async (msg) => {
  if (await reiniciar(msg)) return;
  if (recomendacao) await recomendacao(msg);
});

await startAutoChat();
startDiscordNotifications();
