import fs from 'node:fs';
import OBSWebSocket from 'obs-websocket-js';
import { config, maskUrl } from '../config/env.js';

const RESOURCE_NOT_FOUND = 600;
const FADE_FILTER = 'Bridge Fade';
const FADE_FRAME_MS = config.tuning.fadeFrameMs;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Layout predefinido (src/config/obs-layout.json, gerado por npm run layout:importar):
// posição, tamanho, ordem e visibilidade por papel da fonte. Vale só para itens que a
// bridge cria do zero; o que já existe no OBS (e foi ajustado à mão) não é tocado.
function loadLayout() {
  const file = config.obs.layoutFile;
  if (!file) return null;
  try {
    const layout = JSON.parse(fs.readFileSync(file, 'utf8'));
    return layout?.sources ? layout : null;
  } catch (error) {
    console.warn(`[OBS Service] Layout predefinido ignorado (${file}): ${error.message}`);
    return null;
  }
}

// Nome da fonte (configurável no .env) -> papel usado no arquivo de layout.
function layoutRoles() {
  const o = config.obs;
  const pairs = [
    ['rift', o.riftSource?.name], ['personagem', o.characterSource?.name], ['top10', o.top10Source?.name],
    ['forja', o.forgeSource?.name], ['drop', o.dropSource?.name], ['topForjas', o.topForgesSource?.name],
    ['topDrops', o.topDropsSource?.name], ['forjasLive', o.liveTotalsSource?.name],
    ['duelo', o.duelSource?.name], ['spotify', o.spotifySource?.name], ['zonaInfo', o.zoneInfoSource?.name],
    ['cenaZonas', o.zoneGroup], ['cenaForja', o.forgeGroup], ['cenaDrop', o.dropGroup],
    ...(o.zoneSources ?? []).map(({ name }) => ['zona', name]),
  ];
  return new Map(pairs.filter(([, name]) => name).map(([role, name]) => [name, role]));
}

class OBSService {
  constructor() {
    this.obs = new OBSWebSocket();
    this.isConnected = false;
    this.isConnecting = false;
    this.isStopping = false;
    this.reconnectTimer = null;
    this.lastPayloadHash = '';
    this.sceneItemIds = new Map();
    this.currentCharacter = '';
    this.hasFadeFilter = false;
    this.currentZone = '';
    this.layout = null;
    this.layoutRoles = new Map();
    this.layoutScale = { x: 1, y: 1 };
    this.watchedZoneFiles = new Map();
    this.zoneReloadTimers = new Map();

    this.obs.on('ConnectionClosed', () => {
      const wasConnected = this.isConnected;
      this.isConnected = false;
      this.resetCaches();

      if (this.isStopping) return;
      if (wasConnected) {
        console.warn(`[OBS Service] Conexão perdida. Tentando reconectar em ${config.obs.reconnectDelayMs / 1000}s...`);
      }
      this.scheduleReconnect();
    });
  }

  resetCaches() {
    this.lastPayloadHash = '';
    this.sceneItemIds.clear();
    this.currentZone = '';
  }

  scheduleReconnect() {
    if (this.reconnectTimer || this.isStopping) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, config.obs.reconnectDelayMs);
  }

  async connect() {
    if (this.isConnected || this.isConnecting || this.isStopping) return;
    this.isConnecting = true;

    try {
      await this.obs.connect(config.obs.url, config.obs.password);
      this.isConnected = true;
      console.log('[OBS Service] Conectado ao OBS Studio com sucesso.');
      await this.loadLayout();
      await this.ensureScene();
      await this.ensureRiftSource();
      await this.ensureCharacterSource();
      await this.ensureTop10Source();
      await this.ensureForgeSource();
      await this.ensureDropSource();
      await this.ensureTopPageSources();
      await this.ensureZoneSources();
    } catch (error) {
      this.isConnected = false;
      console.error(`[OBS Service] Falha na conexão: ${error.message}`);
      this.scheduleReconnect();
    } finally {
      this.isConnecting = false;
    }
  }

  async disconnect() {
    this.isStopping = true;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.unwatchZoneFiles();
    if (this.isConnected) {
      await this.obs.disconnect();
    }
  }

  async ensureScene() {
    const sceneName = config.obs.sceneName;
    if (!sceneName) return;
    const { scenes } = await this.obs.call('GetSceneList');
    if (scenes.some((scene) => scene.sceneName === sceneName)) return;
    await this.obs.call('CreateScene', { sceneName });
    this.sceneItemIds.clear();
    console.log(`[OBS Service] Cena "${sceneName}" criada.`);
  }

  async ensureRiftSource() {
    const source = config.obs.riftSource;
    if (!source) return;
    const { name, url, width, height } = source;
    await this.ensureBrowserSource(name, { url, width, height }, { refresh: 'ifChanged' });
  }

  async ensureCharacterSource() {
    const source = config.obs.characterSource;
    if (!source) return;
    this.currentCharacter = '';
    const { name, width, height, css, bridgeUrl } = source;
    const ok = bridgeUrl
      ? await this.ensureBrowserSource(name, { url: bridgeUrl, width, height, css: '' }, { refresh: true })
      : await this.ensureBrowserSource(name, { width, height, css });
    if (ok) {
      await this.ensureFadeFilter(name);
    }
  }

  async ensureTop10Source() {
    const source = config.obs.top10Source;
    if (!source) return;
    const { name, url, width, height } = source;
    await this.ensureBrowserSource(name, { url, width, height, css: '' }, { refresh: true });
  }

  async ensureForgeSource() {
    const source = config.obs.forgeSource;
    if (!source) return;
    const { name, url, width, height } = source;
    const where = await this.resolveContainer(config.obs.forgeGroup, 'forja');
    await this.ensureBrowserSource(name, { url, width, height, css: '' }, { refresh: true, ...where });
  }

  async ensureDropSource() {
    const source = config.obs.dropSource;
    if (!source) return;
    const { name, url, width, height } = source;
    const where = await this.resolveContainer(config.obs.dropGroup, 'drop');
    await this.ensureBrowserSource(name, { url, width, height, css: '' }, { refresh: true, ...where });
  }

  async ensureTopPageSources() {
    const pages = [
      [config.obs.topForgesSource, config.obs.forgeGroup, 'forja'],
      [config.obs.topDropsSource, config.obs.dropGroup, 'drop'],
      [config.obs.liveTotalsSource, config.obs.forgeGroup, 'forja'],
      [config.obs.duelSource, null, 'duelo'],
      [config.obs.spotifySource, null, 'spotify'],
      [config.obs.zoneInfoSource, null, 'zona'],
    ];
    for (const [source, group, label] of pages) {
      if (!source) continue;
      const { name, url, width, height } = source;
      const where = await this.resolveContainer(group, label);
      await this.ensureBrowserSource(name, { url, width, height, css: '' }, { refresh: true, ...where });
    }
  }

  async ensureZoneSources() {
    const sources = config.obs.zoneSources;
    if (!sources) return;
    this.currentZone = '';
    const where = await this.resolveContainer(config.obs.zoneGroup, 'zona', { toBack: true });
    this.zoneScene = where.group ?? where.sceneName;
    for (const { name, file } of sources) {
      const settings = {
        is_local_file: true, looping: true, restart_on_activate: false, close_when_inactive: false,
      };
      if (file) settings.local_file = file;
      await this.ensureInput(name, settings, {
        inputKind: 'ffmpeg_source', enabled: false, toBack: true, sceneName: this.zoneScene,
      });
    }
    this.watchZoneFiles(sources);
  }

  // O OBS não percebe quando o vídeo é sobrescrito no disco: ao mudar a data ou o
  // tamanho do arquivo, a fonte é recarregada (caminho apagado e reposto, o que obriga
  // o OBS a reabrir o arquivo). Só vale para arquivos que a bridge enxerga.
  watchZoneFiles(sources) {
    for (const { name, file } of sources) {
      if (!file || this.watchedZoneFiles.has(file)) continue;
      const listener = (curr, prev) => {
        if (!curr.mtimeMs || (curr.mtimeMs === prev.mtimeMs && curr.size === prev.size)) return;
        clearTimeout(this.zoneReloadTimers.get(name));
        // Espera o arquivo parar de mudar (gravação em andamento) antes de recarregar.
        this.zoneReloadTimers.set(name, setTimeout(() => {
          this.zoneReloadTimers.delete(name);
          this.reloadZoneSource(name, file);
        }, 3000));
      };
      fs.watchFile(file, { interval: 2000 }, listener);
      this.watchedZoneFiles.set(file, listener);
    }
  }

  unwatchZoneFiles() {
    for (const [file, listener] of this.watchedZoneFiles) fs.unwatchFile(file, listener);
    this.watchedZoneFiles.clear();
    for (const timer of this.zoneReloadTimers.values()) clearTimeout(timer);
    this.zoneReloadTimers.clear();
  }

  async reloadZoneSource(name, file) {
    if (!this.isConnected) return;
    try {
      await this.obs.call('SetInputSettings', { inputName: name, inputSettings: { local_file: '' } });
      await sleep(300);
      await this.obs.call('SetInputSettings', { inputName: name, inputSettings: { local_file: file, looping: true } });
      console.log(`[OBS Service] Vídeo alterado no disco; fonte "${name}" recarregada.`);
    } catch (error) {
      console.error(`[OBS Service] Não foi possível recarregar a fonte "${name}": ${error.message}`);
    }
  }

  async resolveContainer(name, label, { toBack = false } = {}) {
    const main = config.obs.sceneName;
    if (!name || name === main) return { sceneName: main, group: null };

    const { groups } = await this.obs.call('GetGroupList');
    if (groups.includes(name)) {
      if (!await this.hasSceneItem(main, name)) {
        console.error(`[OBS Service] Já existe um grupo "${name}" fora da cena "${main}", então a cena "${name}" para as fontes de ${label} não pode ser criada. Remova ou renomeie esse grupo no OBS e reinicie a bridge.`);
      }
      return { sceneName: main, group: name };
    }

    const { scenes } = await this.obs.call('GetSceneList');
    if (!scenes.some((scene) => scene.sceneName === name)) {
      await this.obs.call('CreateScene', { sceneName: name });
      console.log(`[OBS Service] Cena "${name}" criada para as fontes de ${label}.`);
    }
    if (!await this.hasSceneItem(main, name)) {
      const { sceneItemId } = await this.obs.call('CreateSceneItem', {
        sceneName: main, sourceName: name, sceneItemEnabled: this.layoutFor(name)?.enabled ?? true,
      });
      await this.placeNewItem(main, sceneItemId, name, {}, toBack);
      console.log(`[OBS Service] Cena "${name}" adicionada como fonte em "${main}".`);
    }
    return { sceneName: name, group: null };
  }

  async moveFromMain(name, sceneName) {
    const main = config.obs.sceneName;
    try {
      const fromId = await this.getSceneItemId(main, name);
      const toId = await this.getSceneItemId(sceneName, name);
      const { sceneItemTransform } = await this.obs.call('GetSceneItemTransform', { sceneName: main, sceneItemId: fromId });
      const { sceneItemEnabled } = await this.obs.call('GetSceneItemEnabled', { sceneName: main, sceneItemId: fromId });
      const transform = { ...sceneItemTransform };
      for (const key of ['width', 'height', 'sourceWidth', 'sourceHeight']) delete transform[key];
      if (!(transform.boundsWidth >= 1) || !(transform.boundsHeight >= 1)) {
        delete transform.boundsWidth;
        delete transform.boundsHeight;
      }
      await this.obs.call('SetSceneItemTransform', { sceneName, sceneItemId: toId, sceneItemTransform: transform });
      await this.obs.call('SetSceneItemEnabled', { sceneName, sceneItemId: toId, sceneItemEnabled });
      await this.obs.call('RemoveSceneItem', { sceneName: main, sceneItemId: fromId });
      this.sceneItemIds.delete(`${main}\0${name}`);
      console.log(`[OBS Service] Fonte "${name}" movida de "${main}" para a cena "${sceneName}".`);
    } catch (error) {
      console.warn(`[OBS Service] Não foi possível mover "${name}" para "${sceneName}": ${error.message}. Ela ficou nas duas cenas; apague a de "${main}" à mão.`);
    }
  }

  async showZone(slug) {
    const sources = config.obs.zoneSources;
    if (!sources || !slug || slug === this.currentZone) return;
    const sceneName = this.zoneScene || config.obs.sceneName;
    const ordered = [...sources].sort((a, b) => (b.slug === slug) - (a.slug === slug));
    for (const { slug: itemSlug, name } of ordered) {
      const sceneItemId = await this.getSceneItemId(sceneName, name);
      await this.obs.call('SetSceneItemEnabled', { sceneName, sceneItemId, sceneItemEnabled: itemSlug === slug });
    }
    this.currentZone = slug;
    const zone = sources.find((z) => z.slug === slug);
    console.log(`[OBS Service] Fundo da zona: ${zone?.zoneName ?? slug} ("${zone?.name}")`);
  }

  async ensureFadeFilter(sourceName) {
    try {
      try {
        await this.obs.call('GetSourceFilter', { sourceName, filterName: FADE_FILTER });
      } catch (error) {
        if (error.code !== RESOURCE_NOT_FOUND) throw error;
        await this.obs.call('CreateSourceFilter', {
          sourceName, filterName: FADE_FILTER, filterKind: 'color_filter_v2', filterSettings: { opacity: 1 },
        });
        console.log(`[OBS Service] Filtro "${FADE_FILTER}" criado em "${sourceName}" (transição suave).`);
      }
      await this.setOpacity(sourceName, 1);
      this.hasFadeFilter = true;
    } catch (error) {
      this.hasFadeFilter = false;
      console.error(`[OBS Service] Sem transição suave em "${sourceName}": ${error.message}`);
    }
  }

  setOpacity(sourceName, opacity) {
    return this.obs.call('SetSourceFilterSettings', {
      sourceName, filterName: FADE_FILTER, filterSettings: { opacity },
    });
  }

  async fade(sourceName, from, to, durationMs) {
    const steps = Math.max(1, Math.round(durationMs / FADE_FRAME_MS));
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const eased = t * t * (3 - 2 * t);
      await this.setOpacity(sourceName, from + (to - from) * eased);
      if (i < steps) await sleep(FADE_FRAME_MS);
    }
  }

  ensureBrowserSource(name, settings, { refresh = false, group = null, sceneName } = {}) {
    return this.ensureInput(name, settings, { refresh, group, sceneName });
  }

  async ensureInput(name, settings, {
    inputKind = 'browser_source', refresh = false, enabled = true, toBack = false,
    sceneName = config.obs.sceneName, group = null,
  } = {}) {

    try {
      let current = null;
      try {
        current = await this.obs.call('GetInputSettings', { inputName: name });
      } catch (error) {
        if (error.code !== RESOURCE_NOT_FOUND) throw error;
      }

      if (!current) {
        const { sceneItemId } = await this.obs.call('CreateInput', {
          sceneName,
          inputName: name,
          inputKind,
          inputSettings: settings,
          sceneItemEnabled: this.layoutFor(name)?.enabled ?? enabled,
        });
        await this.placeNewItem(sceneName, sceneItemId, name, settings, toBack);
        const where = settings.url ? `: ${maskUrl(settings.url)}` : settings.local_file ? `: ${settings.local_file}` : '';
        console.log(`[OBS Service] Fonte "${name}" criada na cena "${sceneName}"${where}`);
        if (group) this.warnGroup(name, group);
        return true;
      }

      if (current.inputKind !== inputKind) {
        console.error(`[OBS Service] A fonte "${name}" já existe mas é do tipo ${current.inputKind} (esperado ${inputKind}); não foi alterada.`);
        return false;
      }

      const changed = Object.fromEntries(
        Object.entries(settings).filter(([key, value]) => current.inputSettings[key] !== value),
      );
      if (Object.keys(changed).length > 0) {
        await this.obs.call('SetInputSettings', { inputName: name, inputSettings: changed });
        const what = changed.url ? `: ${maskUrl(changed.url)}` : ` (${Object.keys(changed).join(', ')})`;
        console.log(`[OBS Service] Fonte "${name}" atualizada${what}`);
      }
      if (refresh === true || (refresh === 'ifChanged' && Object.keys(changed).length > 0)) {
        await this.obs.call('PressInputPropertiesButton', { inputName: name, propertyName: 'refreshnocache' });
      }

      if (group && await this.hasSceneItem(group, name)) return true;

      if (!await this.hasSceneItem(sceneName, name)) {
        const { sceneItemId } = await this.obs.call('CreateSceneItem', {
          sceneName, sourceName: name, sceneItemEnabled: this.layoutFor(name)?.enabled ?? enabled,
        });
        await this.placeNewItem(sceneName, sceneItemId, name, settings, toBack);
        console.log(`[OBS Service] Fonte "${name}" adicionada a "${sceneName}".`);
      }
      if (sceneName !== config.obs.sceneName && await this.hasSceneItem(config.obs.sceneName, name)) {
        await this.moveFromMain(name, sceneName);
      }
      if (group) this.warnGroup(name, group);
      return true;
    } catch (error) {
      console.error(`[OBS Service] Não foi possível preparar a fonte "${name}": ${error.message}`);
      return false;
    }
  }

  async showCharacter(login, textCss = '') {
    const source = config.obs.characterSource;
    if (!source || !this.isConnected || !login) return false;

    const url = `${source.siteUrl}/perfil/twitch/${encodeURIComponent(login.toLowerCase())}`;
    const css = textCss ? `${source.css}\n${textCss}` : source.css;
    const key = `${url}\n${css}`;
    if (key === this.currentCharacter) return true;

    const animate = this.hasFadeFilter;
    try {
      if (animate && this.currentCharacter) await this.fade(source.name, 1, 0, source.fadeMs);
      else if (animate) await this.setOpacity(source.name, 0);

      await this.obs.call('SetInputSettings', { inputName: source.name, inputSettings: { url, css } });
      this.currentCharacter = key;

      if (animate) {
        await sleep(source.loadMs);
        await this.fade(source.name, 0, 1, source.fadeMs);
      }
      return true;
    } catch (error) {
      console.error(`[OBS Service] Erro ao trocar o personagem em "${source.name}": ${error.message}`);
      if (animate && this.isConnected) await this.setOpacity(source.name, 1).catch(() => {});
      return false;
    }
  }

  async loadLayout() {
    this.layout = loadLayout();
    this.layoutRoles = layoutRoles();
    this.layoutScale = { x: 1, y: 1 };
    if (!this.layout) return;
    // O layout foi feito numa tela (ex.: 1920x1080); noutra resolução, posições e tamanhos
    // são proporcionais à resolução base do OBS.
    try {
      const { baseWidth, baseHeight } = await this.obs.call('GetVideoSettings');
      const canvas = this.layout.canvas ?? {};
      if (canvas.width > 0 && canvas.height > 0 && baseWidth > 0 && baseHeight > 0) {
        this.layoutScale = { x: baseWidth / canvas.width, y: baseHeight / canvas.height };
      }
    } catch (error) {
      console.warn(`[OBS Service] Resolução do OBS indisponível, layout em ${this.layout.canvas?.width}x${this.layout.canvas?.height}: ${error.message}`);
    }
  }

  layoutFor(name) {
    const role = this.layoutRoles.get(name);
    return role ? this.layout?.sources?.[role] ?? null : null;
  }

  // Item recém-criado: aplica o layout predefinido (se houver) ou só manda para o fundo.
  async placeNewItem(sceneName, sceneItemId, name, settings, toBack) {
    const entry = this.layoutFor(name);
    if (toBack && entry?.order === undefined) {
      await this.obs.call('SetSceneItemIndex', { sceneName, sceneItemId, sceneItemIndex: 0 });
    }
    if (entry) await this.applyLayout(sceneName, sceneItemId, name, entry, settings);
  }

  async applyLayout(sceneName, sceneItemId, name, entry, settings = {}) {
    const { x: fx, y: fy } = this.layoutScale;
    try {
      const transform = { positionX: entry.x * fx, positionY: entry.y * fy };
      if (entry.width > 0 && entry.height > 0 && settings.width > 0 && settings.height > 0) {
        // Tamanho final na tela, mesmo se a largura/altura da fonte mudar no .env.
        transform.scaleX = (entry.width * fx) / settings.width;
        transform.scaleY = (entry.height * fy) / settings.height;
      } else {
        transform.scaleX = entry.scaleX ?? 1;
        transform.scaleY = entry.scaleY ?? 1;
      }
      if (entry.alignment !== undefined) transform.alignment = entry.alignment;
      if (entry.rotation) transform.rotation = entry.rotation;
      if (entry.bounds) {
        transform.boundsType = entry.bounds.type;
        transform.boundsWidth = Math.max(1, entry.bounds.width * fx);
        transform.boundsHeight = Math.max(1, entry.bounds.height * fy);
        transform.boundsAlignment = entry.bounds.alignment ?? 0;
      }
      if (entry.crop) {
        transform.cropLeft = entry.crop.left ?? 0;
        transform.cropTop = entry.crop.top ?? 0;
        transform.cropRight = entry.crop.right ?? 0;
        transform.cropBottom = entry.crop.bottom ?? 0;
      }
      await this.obs.call('SetSceneItemTransform', { sceneName, sceneItemId, sceneItemTransform: transform });
      if (entry.order !== undefined) await this.placeByOrder(sceneName, sceneItemId, entry);
      console.log(`[OBS Service] Posição predefinida aplicada em "${name}".`);
    } catch (error) {
      console.warn(`[OBS Service] Não foi possível aplicar a posição predefinida em "${name}": ${error.message}`);
    }
  }

  // Põe o item logo abaixo da fonte da bridge que fica acima dele no layout; sem nenhuma,
  // ele continua no topo (onde o OBS cria).
  async placeByOrder(sceneName, sceneItemId, entry) {
    const { sceneItems } = await this.obs.call('GetSceneItemList', { sceneName });
    let target = null;
    for (const item of sceneItems) {
      if (item.sceneItemId === sceneItemId) continue;
      const other = this.layoutFor(item.sourceName);
      if (other?.scene !== entry.scene || other.order === undefined || other.order <= entry.order) continue;
      if (target === null || item.sceneItemIndex < target) target = item.sceneItemIndex;
    }
    if (target !== null) {
      await this.obs.call('SetSceneItemIndex', { sceneName, sceneItemId, sceneItemIndex: target });
    }
  }

  async getSceneItemId(sceneName, sourceName) {
    const key = `${sceneName}\0${sourceName}`;
    if (this.sceneItemIds.has(key)) return this.sceneItemIds.get(key);

    const { sceneItemId } = await this.obs.call('GetSceneItemId', { sceneName, sourceName });
    this.sceneItemIds.set(key, sceneItemId);
    return sceneItemId;
  }

  async hasSceneItem(sceneName, sourceName) {
    try {
      await this.getSceneItemId(sceneName, sourceName);
      return true;
    } catch (error) {
      if (error.code !== RESOURCE_NOT_FOUND) throw error;
      return false;
    }
  }

  warnGroup(name, group) {
    console.warn(`[OBS Service] Arraste a fonte "${name}" para o grupo "${group}" no OBS (o obs-websocket não move fontes para grupos).`);
  }

  async syncData(data) {
    if (!this.isConnected || !data) return;

    const currentHash = JSON.stringify(data);
    if (currentHash === this.lastPayloadHash) return;

    let zoneOk = true;
    if (data.zona && config.obs.zoneSources) {
      try {
        await this.showZone(data.zona);
      } catch (error) {
        zoneOk = false;
        this.sceneItemIds.clear();
        console.error(`[OBS Service] Erro ao trocar o fundo da zona: ${error.message}`);
      }
    }

    if (zoneOk) this.lastPayloadHash = currentHash;
    console.log('[OBS Service] Estado sincronizado:', data);
  }

  /** Encerra a transmissão (!stoplive). Devolve false se o OBS não estava transmitindo. */
  async stopStream() {
    if (!this.isConnected) throw new Error('bridge sem conexão com o OBS');
    const { outputActive } = await this.obs.call('GetStreamStatus');
    if (!outputActive) return false;
    await this.obs.call('StopStream');
    return true;
  }
}

export const obsService = new OBSService();
