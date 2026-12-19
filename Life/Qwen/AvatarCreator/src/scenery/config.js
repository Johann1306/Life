// P5-Scenery : base commune du décor (seed + palette). Réutilisée par toutes les tâches P5.

export const SCENERY_SEED = 20261218;

// Rayon de la clairière plane autour de l'origine (h = 0 à l'intérieur).
export const CLEARING_RADIUS = 5;
// Rayon du cercle de la foule (cf. src/avatar/crowd.js).
export const CROWD_RADIUS = 3.5;
// Côté du terrain (m).
export const GROUND_SIZE = 60;

// Palette décor : hex "#rrggbb" comme src/avatar/palette.js.
export const PALETTE = {
  grassLight: '#6f8f4a',
  grassDark: '#4e6b3f',
  bark: '#6b4a2f',
  foliage: ['#3f6b3a', '#557d3b', '#2f5a45'],
  flowers: ['#e8d44f', '#d9576b', '#b07ad9', '#f2f2f2'],
  rock: '#8a8578',
  snow: '#e9eef2',
  skyTop: '#1a1a2e',
  skyBottom: '#3b3358',
  fog: '#1a1a2e'
};

// T06 : fog de scène (option (b) du brief) — étendue pour que terrain/forêt restent lisibles
// sans former un mur opaque ; les montagnes (fog:false) portent seules l'atmosphère lointaine.
export const FOG_NEAR = 25;
export const FOG_FAR = 95;
