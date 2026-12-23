// Raridades do jogo, na ordem do jogo, com a cor usada nos overlays.
export const RARITIES = [
  { value: 'comum', label: 'Comum', color: '#c9c5d8' },
  { value: 'incomum', label: 'Incomum', color: '#6be08a' },
  { value: 'raro', label: 'Raro', color: '#58a8ff' },
  { value: 'epico', label: 'Épico', color: '#c77dff' },
  { value: 'lendario', label: 'Lendário', color: '#ffb62e' },
  { value: 'evento', label: 'Evento', color: '#ff7a1a' },
  { value: 'imortal', label: 'Imortal', color: '#ff2d3d' },
  { value: 'arcano', label: 'Arcano', color: '#eb34b1' },
  { value: 'celestial', label: 'Celestial', color: '#8fd3ff' },
];

export const RARITY_ORDER = RARITIES.map((r) => r.value);
