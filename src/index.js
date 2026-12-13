import { config, maskUrl } from './config/env.js';
import { fetchOverlayData } from './services/jsonService.js';
import { obsService } from './services/obsService.js';
import { startRiftProxy, pushForgeEvent, pushDropEvent } from './services/riftProxy.js';
import { startTwitchChat, stopTwitchChat } from './services/twitchChat.js';
import { startAutoChat, stopAutoChat } from './services/autoChat.js';
import { startDiscordRaid, stopDiscordRaid } from './services/discordRaid.js';
import { startDiscordNotifications, stopDiscordNotifications } from './services/discordNotifications.js';
import { startSpotify, stopSpotify } from './services/spotifyService.js';
import { startCharacterRotation, stopCharacterRotation } from './services/characterRotator.js';
import { startDuels, stopDuels, handleDuelCommand } from './services/duelService.js';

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

async function shutdown(signal) {
  console.log(`\nRecebido ${signal}. Encerrando...`);
  clearTimeout(pollTimer);
  stopCharacterRotation();
  stopDuels();
  stopTwitchChat();
  stopAutoChat();
  stopSpotify();
  stopDiscordRaid();
  stopDiscordNotifications();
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

  startTwitchChat(pushForgeEvent, config.riftProxy ? handleDuelCommand : null, pushDropEvent);

  startAutoChat();
  startSpotify();
  startDiscordRaid();
  startDiscordNotifications();
}

bootstrap();
