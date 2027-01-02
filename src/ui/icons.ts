export type GameIconId =
  // Weapons (8 + legacy)
  | 'weapon_fists'
  | 'weapon_melee'
  | 'weapon_bow'
  | 'weapon_battle_axe'
  | 'weapon_halberd'
  | 'weapon_greatsword'
  | 'weapon_frost_glaive'
  | 'weapon_sunblade'
  | 'weapon_pistol'
  | 'weapon_shotgun'
  | 'weapon_ar'
  | 'weapon_rpg'
  // Powerup items (14)
  | 'item_medkit'
  | 'item_boots'
  | 'item_ammo_pouch'
  | 'item_magnet'
  | 'item_vitality_heart'
  | 'item_dash_coil'
  | 'item_armor_plate'
  | 'item_whetstone_scope'
  | 'item_quick_hands'
  | 'item_vampire_fang'
  | 'item_crit_lens'
  | 'item_second_wind'
  | 'item_thunder_ring'
  | 'item_berserker_totem'
  // Maps / Biomes (5)
  | 'map_campaign'
  | 'map_urban'
  | 'map_countryside'
  | 'map_snow'
  | 'map_swamp'
  // Throwable
  | 'throwable_hatchet'
  // Vitals / UI (13)
  | 'heart'
  | 'dash'
  | 'coin'
  | 'chest'
  | 'skull'
  | 'crown'
  | 'play'
  | 'settings'
  | 'pause'
  | 'snowflake'
  | 'shield'
  | 'sword_broken'
  | 'spark'
  | 'jump'
  | 'swap';

const ICON_MARKUP: Record<GameIconId, string> = {
  // Weapons
  weapon_fists:
    '<path d="M7 12V7.5a1.5 1.5 0 0 1 3 0V11m0-3.5a1.5 1.5 0 0 1 3 0V11m0-2.5a1.5 1.5 0 0 1 3 0V11m0-1a1.5 1.5 0 0 1 3 0v4.5a5 5 0 0 1-5 5h-2.5a4.5 4.5 0 0 1-4.5-4.5V12Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.5 14h11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  weapon_melee:
    '<path d="M19.5 4.5 14 5.5 6.8 12.7l4.5 4.5L18.5 10l1-5.5Z" fill="currentColor" fill-opacity="0.25" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M5.5 11.5 12.5 18.5M8.2 15.8l-3.7 3.7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  weapon_bow:
    '<path d="M14.5 3.5c3.5 3.5 3.5 13.5 0 17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M14.5 3.5 7 12l7.5 8.5" stroke="currentColor" stroke-width="1.4" stroke-opacity="0.65" stroke-linejoin="round"/><path d="M3.5 12h16M16.5 9l3.5 3-3.5 3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  weapon_battle_axe:
    '<path d="M12 3.5v17" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><path d="M12 6.5c-3.5-2-6.5-.5-7.5 2.5 1 3 4 4.5 7.5 2.5m0-5c3.5-2 6.5-.5 7.5 2.5-1 3-4 4.5-7.5 2.5" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/>',
  weapon_halberd:
    '<path d="M5.5 19.5 17 8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M18.5 5.5 16.5 10l-3.5-3.5 5.5-1Z" fill="currentColor"/><path d="M14.5 9.5c2 2 2 5-.5 6.5l-2.5-3.5 3-3Z" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  weapon_greatsword:
    '<path d="M20.2 3.8 14.2 5 6 13.2l4.8 4.8L19 9.8l1.2-6Z" fill="currentColor" fill-opacity="0.3" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M5 11.2 12.8 19M8.5 15.5l-4.5 4.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M11 13 17 7" stroke="currentColor" stroke-width="1.4" stroke-opacity="0.85" stroke-linecap="round"/>',
  weapon_frost_glaive:
    '<path d="M4.5 19.5 14 10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12.5 11.5c1-4.5 4.5-7 8-8-.5 3.5-2 7-6 9l-2-1Z" fill="currentColor" fill-opacity="0.3" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><circle cx="12.5" cy="11.5" r="1.4" fill="currentColor"/>',
  weapon_sunblade:
    '<path d="M20.5 3.5 13 4.8 5.2 12.6l6.2 6.2L19.2 11l1.3-7.5Z" fill="currentColor" fill-opacity="0.32" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round"/><path d="M4 11.5 12.5 20M8 16l-4 4M11.5 12.5 18 6" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>',
  weapon_pistol:
    '<path d="M3.5 7.5h15.5a1 1 0 0 1 1 1v2.5a1 1 0 0 1-1 1h-7.8l-1.3 6.5a1 1 0 0 1-1 .8H6a1 1 0 0 1-1-.9l.5-6.4H3.5V7.5Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><path d="M11.5 12.2h3.2a1 1 0 0 1 0 2h-1.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  weapon_shotgun:
    '<path d="M2.5 11.2 6.8 9h14v2.6h-5.2l-1.3 1.4h-4.6L6 16.5H3.2l-.7-5.3Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><path d="M15.8 7.5h5v1.5h-5z" fill="currentColor"/>',
  weapon_ar:
    '<path d="M2.5 10h16.5l2.5 1v1.8h-7.2l-.8 3.2h-2l.4-3.2H9.2l-1.2 4.5H5.5l.8-4.5H2.5V10Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M11 8.5h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  weapon_rpg:
    '<path d="M3 13.5 17 6.5l3 1-14 7-3-1Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"/><path d="M17.5 6.2 21.5 4.2l-1 4.2-3-2.2Z" fill="currentColor"/><path d="M6.2 14.5v3.5M10.5 12.5l1.5 3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',

  // Powerup items
  item_medkit:
    '<rect x="3.5" y="6.5" width="17" height="13" rx="2.5" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8"/><path d="M8.5 6.5V5a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 15.5 5v1.5" stroke="currentColor" stroke-width="1.8"/><path d="M12 10v6M9 13h6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  item_boots:
    '<path d="M6.5 4.5h6v7.8l4.8 2.2A2.2 2.2 0 0 1 18.6 16.5V19H5.5v-4l1-2.5v-8Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M5.5 19h13.5M8.5 8h4M8.5 11h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  item_ammo_pouch:
    '<rect x="4" y="7" width="16" height="12.5" rx="2" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8"/><path d="M4 11h16M9 7V4.5M12 7V4M15 7V4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="10.2" y="12.5" width="3.6" height="2.8" rx="0.6" fill="currentColor"/>',
  item_magnet:
    '<path d="M6 4.5h4v7a2 2 0 0 0 4 0v-7h4v7a6 6 0 0 1-12 0v-7Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M6 8h4M14 8h4" stroke="currentColor" stroke-width="2"/>',
  item_vitality_heart:
    '<path d="M12 20.5S4.5 15.8 4.5 10a4.4 4.4 0 0 1 7.5-3.1A4.4 4.4 0 0 1 19.5 10c0 5.8-7.5 10.5-7.5 10.5Z" fill="currentColor" fill-opacity="0.26" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 9.5v5M9.5 12h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  item_dash_coil:
    '<path d="M5 17c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 5 0M5 12c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 5 0M5 7c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 5 0" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  item_armor_plate:
    '<path d="M12 3 4.5 6.2v5.6c0 4.6 3.2 8.2 7.5 9.4 4.3-1.2 7.5-4.8 7.5-9.4V6.2L12 3Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 7.5v9M8.5 11h7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-opacity="0.8"/>',
  item_whetstone_scope:
    '<circle cx="12" cy="12" r="7" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M12 2.8v3.4M12 17.8v3.4M2.8 12h3.4M17.8 12h3.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  item_quick_hands:
    '<path d="M13 2.8 5.5 13h5.2L9.8 21.2 18.5 10.5h-5.3L13 2.8Z" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/>',
  item_vampire_fang:
    '<path d="M5 6.5h14l-2.2 11.2L14 11l-2 4-2-4-2.8 6.7L5 6.5Z" fill="currentColor" fill-opacity="0.26" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><circle cx="12" cy="19.2" r="1.4" fill="currentColor"/>',
  item_crit_lens:
    '<path d="M12 3 15 9l6 3-6 3-3 6-3-6-6-3 6-3 3-6Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12" r="2" fill="currentColor"/>',
  item_second_wind:
    '<path d="M12 3c2.5 2.4 5 5.4 5 9.2a5 5 0 0 1-10 0C7 8.4 9.5 5.4 12 3Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><path d="M12 20.8v-8.5M9.2 16l2.8-2.2 2.8 2.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="9.5" r="1.4" fill="currentColor"/>',
  item_thunder_ring:
    '<circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="1.7" stroke-opacity="0.65"/><path d="M13.2 5.2 8.2 12.6h4l-1.4 6.2 5-7.4h-4l1.4-6.2Z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>',
  item_berserker_totem:
    '<path d="M5.5 5.5 9 8.5h6l3.5-3-1 6.5c0 4.5-2.2 7.8-5.5 8.8-3.3-1-5.5-4.3-5.5-8.8l-1-6.5Z" fill="currentColor" fill-opacity="0.26" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.5 12.5h1.5m2 0h1.5M9.5 16.5c1.5-1 3.5-1 5 0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',

  // Maps / Biomes
  map_campaign:
    '<circle cx="12" cy="12" r="8.2" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.75"/><path d="m14.8 9.2-1.8 4.4-4.4 1.8 1.8-4.4 4.4-1.8Z" fill="currentColor"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  map_urban:
    '<path d="M3.5 20V9.5h4.5V20M9 20V5h6v15M16 20v-7.5h4.5V20" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><path d="M2.5 20h19M11.2 8.2h1.6M11.2 11.2h1.6M11.2 14.2h1.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  map_countryside:
    '<path d="M3 18.5c3.5-4.5 7.5-4.5 11-1.5 2.5-2 4.8-2.2 7-.5V20H3v-1.5Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10.5 14V7.5m0 0-3.2-2.8m3.2 2.8 3.2-2.8m-3.2 2.8-2.8 3m2.8-3 2.8 3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  map_snow:
    '<path d="M2.5 19.5 9.2 6.8l4.4 7 3-4.3 4.9 10H2.5Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><path d="M7.2 10.6 9.2 9l2 1.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  map_swamp:
    '<path d="M3 18.5c3-1.4 6-1.4 9 0s6 1.4 9 0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 16.5V7.5c0-2 2-3.5 4.5-3.5M12 11c-2.2-1.5-4.5-1.2-6 1m6-3c2.5-1 5-.4 6.5 2" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 12v3m10-3v3.5" stroke="currentColor" stroke-width="1.4" stroke-opacity="0.7" stroke-linecap="round"/>',
  throwable_hatchet:
    '<path d="M5.5 19.5 15.8 9.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M12.5 6.2c2.8-2.2 6-2 7.8.2-1.2 2.4-2.5 4.8-5.3 6.3l-2.5-2.5 0-4Z" fill="currentColor" fill-opacity="0.3" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><path d="M4.5 9.5c1.5-2.5 4-4 7-4.5" stroke="currentColor" stroke-width="1.4" stroke-opacity="0.65" stroke-linecap="round" stroke-dasharray="2 2"/>',

  // Vitals / UI
  heart:
    '<path d="M12 20.2s-7.5-4.7-7.5-10.2a4.3 4.3 0 0 1 7.5-2.9A4.3 4.3 0 0 1 19.5 10c0 5.5-7.5 10.2-7.5 10.2Z" fill="currentColor"/>',
  dash:
    '<path d="M3.5 9h10.5l-2.5-3.2m-6 6.2h13.5l-3 3.2M5.5 15h6.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  coin:
    '<circle cx="12" cy="12" r="8.2" fill="currentColor" fill-opacity="0.25" stroke="currentColor" stroke-width="1.85"/><circle cx="12" cy="12" r="4.6" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.8"/><path d="M12 9.2v5.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  chest:
    '<path d="M3.5 10a4 4 0 0 1 4-4h9a4 4 0 0 1 4 4v8.2a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8V10Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M3.5 11.5h17M8 6v14M16 6v14" stroke="currentColor" stroke-width="1.6"/><rect x="10.4" y="10.5" width="3.2" height="4" rx="0.8" fill="currentColor"/>',
  skull:
    '<path d="M12 3.5a7 7 0 0 0-7 7c0 2.5 1.3 4.6 3.2 5.8V19a1.5 1.5 0 0 0 1.5 1.5h4.6a1.5 1.5 0 0 0 1.5-1.5v-2.7c1.9-1.2 3.2-3.3 3.2-5.8a7 7 0 0 0-7-7Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><circle cx="9.2" cy="11.2" r="1.5" fill="currentColor"/><circle cx="14.8" cy="11.2" r="1.5" fill="currentColor"/><path d="M10.5 16.5v2M13.5 16.5v2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  crown:
    '<path d="M3.5 17.5 2.5 7.5 7.5 11.5 12 4.5l4.5 7 5-4-1 10H3.5Z" fill="currentColor" fill-opacity="0.26" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><path d="M4.5 20.5h15" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  play: '<path d="M7.2 5.4a1 1 0 0 1 1.5-.86l10.2 6.6a1 1 0 0 1 0 1.72l-10.2 6.6a1 1 0 0 1-1.5-.86V5.4Z" fill="currentColor"/>',
  settings:
    '<circle cx="12" cy="12" r="3.2" stroke="currentColor" stroke-width="1.9"/><path d="M12 3.2v2.2m0 13.2v2.2M3.2 12h2.2m13.2 0h2.2m-3.1-6.3-1.6 1.6m-8.2 8.2-1.6 1.6m0-11.4 1.6 1.6m8.2 8.2 1.6 1.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  pause:
    '<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/>',
  snowflake:
    '<path d="M12 3v18M3.5 12h17M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  shield:
    '<path d="M12 3 4.8 6.2v5.4c0 4.5 3 8.1 7.2 9.4 4.2-1.3 7.2-4.9 7.2-9.4V6.2L12 3Z" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  sword_broken:
    '<path d="m18.5 4.5-6 6-3-1-2.5 2.5m-1.5 7.5 3.5-3.5m-2.5-1.5 4 4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="m14.2 13.8 2.8 2.8-1 2.2-3.2-1.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  spark:
    '<path d="M12 3 14.3 9.7 21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3L12 3Z" fill="currentColor"/>',
  jump:
    '<path d="M12 19V5.5m0 0-5 5m5-5 5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 20.5h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-opacity="0.7"/>',
  swap:
    '<path d="M16.5 4.5 20 8l-3.5 3.5M20 8H8.5a4 4 0 0 0-4 4v.5M7.5 19.5 4 16l3.5-3.5M4 16h11.5a4 4 0 0 0 4-4v-.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
};

export function createSvgIcon(id: GameIconId, className = 'ui-icon'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  svg.innerHTML = ICON_MARKUP[id];
  return svg;
}

export function getWeaponIconId(weaponId: string): GameIconId {
  switch (weaponId) {
    case 'melee':
      return 'weapon_melee';
    case 'bow':
      return 'weapon_bow';
    case 'battle_axe':
      return 'weapon_battle_axe';
    case 'halberd':
      return 'weapon_halberd';
    case 'greatsword':
      return 'weapon_greatsword';
    case 'frost_glaive':
      return 'weapon_frost_glaive';
    case 'sunblade':
      return 'weapon_sunblade';
    case 'pistol':
      return 'weapon_pistol';
    case 'shotgun':
      return 'weapon_shotgun';
    case 'ar':
      return 'weapon_ar';
    case 'rpg':
      return 'weapon_rpg';
    default:
      return 'weapon_fists';
  }
}

export function getItemIconId(itemId: string): GameIconId {
  switch (itemId) {
    case 'medkit':
      return 'item_medkit';
    case 'boots':
      return 'item_boots';
    case 'ammo_pouch':
      return 'item_ammo_pouch';
    case 'magnet':
      return 'item_magnet';
    case 'vitality_heart':
      return 'item_vitality_heart';
    case 'dash_coil':
      return 'item_dash_coil';
    case 'armor_plate':
      return 'item_armor_plate';
    case 'whetstone_scope':
      return 'item_whetstone_scope';
    case 'quick_hands':
      return 'item_quick_hands';
    case 'vampire_fang':
      return 'item_vampire_fang';
    case 'crit_lens':
      return 'item_crit_lens';
    case 'second_wind':
      return 'item_second_wind';
    case 'thunder_ring':
      return 'item_thunder_ring';
    case 'berserker_totem':
      return 'item_berserker_totem';
    default:
      return 'spark';
  }
}

export function getMapIconId(mapChoice: string): GameIconId {
  switch (mapChoice) {
    case 'urban':
      return 'map_urban';
    case 'countryside':
      return 'map_countryside';
    case 'snow':
      return 'map_snow';
    case 'swamp':
      return 'map_swamp';
    default:
      return 'map_campaign';
  }
}
