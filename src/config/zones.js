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
];

const RAID_ZONE = 1;

export function zoneSlugFromState(state) {
  if (!state?.live) return null;
  if (state.raid) return ZONES[RAID_ZONE].slug;
  const zone = Number(state.channel?.zone);
  if (!Number.isInteger(zone) || zone < 1) return null;
  return ZONES[(zone - 1) % ZONES.length].slug;
}
