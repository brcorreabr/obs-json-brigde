// Lê um export de coleção de cenas do OBS (Coleção de Cenas > Exportar) e grava
// src/config/obs-layout.json com posição, tamanho, ordem e visibilidade das fontes
// que a bridge cria. Só guarda o layout: URLs, chaves e caminhos do export ficam de fora.
//
// Uso: npm run layout:importar -- "dados das cenas.json"
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(ROOT, '.env'), quiet: true });

const BOUNDS_TYPES = [
  'OBS_BOUNDS_NONE', 'OBS_BOUNDS_STRETCH', 'OBS_BOUNDS_SCALE_INNER', 'OBS_BOUNDS_SCALE_OUTER',
  'OBS_BOUNDS_SCALE_TO_WIDTH', 'OBS_BOUNDS_SCALE_TO_HEIGHT', 'OBS_BOUNDS_MAX_ONLY',
];

const env = (name, fallback) => process.env[name]?.trim() || fallback;

// Papel de cada fonte -> nome dela no export (o mesmo do .env, ou o padrão do .env.example).
const ROLES = {
  rift: env('OBS_FONTE_RIFT', 'fonte-rift'),
  personagem: env('OBS_FONTE_PERSONAGEM', 'fonte-personagem'),
  top10: env('OBS_FONTE_TOP10', 'fonte-top10'),
  forja: env('OBS_FONTE_FORJA', 'fonte-forja'),
  drop: env('OBS_FONTE_DROP', 'fonte-drop'),
  topForjas: env('OBS_FONTE_TOP_FORJAS', 'fonte-top-forjas'),
  topDrops: env('OBS_FONTE_TOP_DROPS', 'fonte-top-drops'),
  forjasLive: env('OBS_FONTE_FORJAS_LIVE', 'fonte-forjas-live'),
  duelo: env('OBS_FONTE_DUELO', 'fonte-duelo'),
  spotify: env('OBS_FONTE_SPOTIFY', 'fonte-spotify'),
  cenaZonas: env('OBS_ZONA_GRUPO', 'fontes-zonas'),
  cenaForja: env('OBS_FORJA_GRUPO', 'fontes-forja'),
  cenaDrop: env('OBS_DROP_GRUPO', 'fontes-drop'),
};
const SCENES = {
  principal: env('OBS_SCENE_NAME', 'Cena RiftStream'),
  zonas: ROLES.cenaZonas,
  forja: ROLES.cenaForja,
  drop: ROLES.cenaDrop,
};
const zonePrefix = `${env('OBS_ZONA_PREFIXO', 'fonte-zona')}-`;

const round = (n) => Math.round(n * 100) / 100;

function roleOf(name) {
  for (const [role, roleName] of Object.entries(ROLES)) if (roleName === name) return role;
  return name.startsWith(zonePrefix) ? 'zona' : null;
}

function itemLayout(item, source, order) {
  const layout = {
    order,
    enabled: item.visible !== false,
    x: round(item.pos.x),
    y: round(item.pos.y),
  };
  const w = Number(source?.settings?.width);
  const h = Number(source?.settings?.height);
  if (source?.id === 'browser_source' && w > 0 && h > 0) {
    // Tamanho final na tela: a bridge recalcula a escala se a largura/altura da fonte mudar.
    layout.width = round(w * item.scale.x);
    layout.height = round(h * item.scale.y);
  } else {
    layout.scaleX = item.scale.x;
    layout.scaleY = item.scale.y;
  }
  if (item.bounds_type) {
    layout.bounds = {
      type: BOUNDS_TYPES[item.bounds_type] ?? 'OBS_BOUNDS_NONE',
      width: item.bounds.x,
      height: item.bounds.y,
      alignment: item.bounds_align ?? 0,
    };
  }
  if (item.align !== undefined && item.align !== 5) layout.alignment = item.align;
  if (item.rot) layout.rotation = item.rot;
  const crop = {
    left: item.crop_left, top: item.crop_top, right: item.crop_right, bottom: item.crop_bottom,
  };
  if (Object.values(crop).some(Boolean)) layout.crop = crop;
  return layout;
}

const file = process.argv[2];
if (!file) {
  console.error('Uso: npm run layout:importar -- "<export do OBS>.json"');
  process.exit(1);
}
const data = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
const sourcesByName = new Map((data.sources ?? []).map((s) => [s.name, s]));

const out = {
  canvas: { width: data.resolution?.x ?? 1920, height: data.resolution?.y ?? 1080 },
  sources: {},
};
const ignored = [];
for (const [sceneRole, sceneName] of Object.entries(SCENES)) {
  const scene = sourcesByName.get(sceneName);
  if (scene?.id !== 'scene') continue;
  scene.settings.items.forEach((item, order) => {
    const role = roleOf(item.name);
    if (!role) {
      ignored.push(`${sceneName} > ${item.name}`);
      return;
    }
    if (role === 'zona') {
      // Todas as zonas ocupam o mesmo lugar; a visibilidade é da bridge (zona atual).
      if (out.sources.zona) return;
      const layout = itemLayout(item, sourcesByName.get(item.name), order);
      delete layout.order;
      delete layout.enabled;
      out.sources.zona = { scene: sceneRole, ...layout };
      return;
    }
    out.sources[role] = { scene: sceneRole, ...itemLayout(item, sourcesByName.get(item.name), order) };
  });
}

const target = path.join(ROOT, 'src', 'config', 'obs-layout.json');
fs.writeFileSync(target, `${JSON.stringify(out, null, 2)}\n`);
console.log(`Layout de ${Object.keys(out.sources).length} fontes gravado em ${path.relative(ROOT, target)}:`);
console.log(`  ${Object.keys(out.sources).join(', ')}`);
if (ignored.length) console.log(`Ignoradas (a bridge não cria): ${ignored.join('; ')}`);
