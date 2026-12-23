export const ZONES = [
  { slug: 'ruinas', name: 'Ruínas Esquecidas' },
  { slug: 'cavernas', name: 'Cavernas Goblin' },
  { slug: 'cripta', name: 'Cripta Gélida' },
  { slug: 'fornalha', name: 'Fornalha Infernal' },
  { slug: 'pantano', name: 'Pântano Sombrio' },
  { slug: 'recife', name: 'Recife Abissal' },
  { slug: 'galaxia', name: 'Galáxia Hostil' },
  { slug: 'circo', name: 'Circo dos Horrores' },
  { slug: 'cidade', name: 'Cidade Mecânica' },
  { slug: 'dojo', name: 'Dojo Sakura' },
  { slug: 'biblioteca', name: 'Biblioteca Proibida' },
];

// Fundos de evento: trocam o fundo da zona enquanto o RiftStream informa o evento (state.event).
export const EVENT_ZONES = [
  { slug: 'meteoro', name: 'Evento · Meteoro de Ouro', event: 'goldmeteor' },
];

// Todos os fundos com fonte de vídeo no OBS (zonas + eventos).
export const BACKGROUNDS = [...ZONES, ...EVENT_ZONES];

// Eventos especiais do RiftStream (state.event), com o texto e a cor do próprio overlay.
export const EVENTS = {
  halloween: { text: 'NOITE DAS ABÓBORAS', sub: 'Cuidado com o Conde Vampiro', color: '#ff9a2a' },
  christmas: { text: 'NATAL SOMBRIO', sub: 'O Papai Noel não está bem...', color: '#ff5a5a' },
  goldmeteor: { text: 'METEORO DE OURO', sub: 'Quebrem a pedra!', color: '#ffd24a' },
  purgatory: { text: 'PURGATÓRIO', sub: 'Inimigos de todo o jogo!', color: '#b06bff' },
  battle: { text: 'BATALHA DE LIVES', sub: 'Mostre quem é mais forte', color: '#6ad8ff' },
};

export function zoneName(zone) {
  const n = Math.trunc(Number(zone));
  return Number.isInteger(n) && n >= 1 ? ZONES[(n - 1) % ZONES.length].name : '';
}

const RAID_ZONE = 1;

export function eventKey(event) {
  if (!event) return '';
  if (typeof event === 'string') return event;
  return String(event.key ?? event.name ?? event.id ?? '');
}

export function zoneSlugFromState(state) {
  if (!state?.live) return null;
  if (state.raid) return ZONES[RAID_ZONE].slug;
  const key = eventKey(state.event);
  const eventZone = key && EVENT_ZONES.find((z) => z.event === key);
  if (eventZone) return eventZone.slug;
  const zone = Number(state.channel?.zone);
  if (!Number.isInteger(zone) || zone < 1) return null;
  return ZONES[(zone - 1) % ZONES.length].slug;
}
