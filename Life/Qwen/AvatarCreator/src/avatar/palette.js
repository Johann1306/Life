// Valheim-flavored palettes: earth tones, linen, iron, muted natural hues.

export const SKIN_TONES = [
  '#e8c4a0', // pale linen
  '#d9b08c', // light tan
  '#c9a07a', // default weathered
  '#b08560', // tanned
  '#8d6748', // umber
  '#6f4f37'  // deep earth
];

export const HAIR_COLORS = [
  '#f0e0c0', // fair/white-blond
  '#d9b46a', // golden blond
  '#8a5a2b', // amber brown
  '#3b2a1e', // dark brown
  '#1f1a16', // near black
  '#a03c2a', // rust red
  '#7d7a72'  // iron grey
];

export const EYE_COLORS = [
  '#4a7fb5', // steel blue
  '#6fa38a', // moss green
  '#8a6f4a', // hazel
  '#3d3a35', // slate
  '#b57f3a', // amber
  '#7a5fa0'  // twilight violet (rare accent)
];

export const OUTFIT_COLORS = [
  { primary: '#6b4f35', secondary: '#a89a7c' }, // leather + linen
  { primary: '#4a5340', secondary: '#8f8a6d' }, // moss + flax
  { primary: '#5a4a52', secondary: '#9c8f92' }, // heather + ash
  { primary: '#3f4a55', secondary: '#8b96a0' }, // iron blue + mist
  { primary: '#7a3f2e', secondary: '#c2a878' }, // rust + sand
  { primary: '#2e2a26', secondary: '#6f675c' }, // charcoal + soot
  { primary: '#55604a', secondary: '#b0a884' }, // olive + raw linen
  { primary: '#6e5a3a', secondary: '#4a3f30' }  // wool brown + dark leather
];

function pick(rng, arr) {
  const i = Math.floor(rng() * arr.length) % arr.length;
  return arr[i];
}

export function randomSkinTone(rng) {
  return pick(rng, SKIN_TONES);
}

export function randomHairColor(rng) {
  return pick(rng, HAIR_COLORS);
}

export function randomEyeColor(rng) {
  return pick(rng, EYE_COLORS);
}

// Returns a coherent outfit couple { primary, secondary }.
export function randomOutfit(rng) {
  const c = pick(rng, OUTFIT_COLORS);
  return { primary: c.primary, secondary: c.secondary };
}