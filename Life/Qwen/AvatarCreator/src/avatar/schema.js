export const SPEC_VERSION = 1;

// Énumérations des champs "shape"/"style" (source unique, utilisée par l'éditeur).
export const EYE_SHAPES = ['round', 'narrow', 'wide', 'closed'];
export const BROW_SHAPES = ['none', 'flat', 'angled', 'arched'];
export const NOSE_SHAPES = ['none', 'small', 'hooked', 'broad'];
export const MOUTH_SHAPES = ['neutral', 'smile', 'frown', 'open'];
export const EAR_SHAPES = ['none', 'small', 'pointed'];
export const BEARD_SHAPES = ['none', 'stubble', 'full'];
export const HAIR_STYLES = ['bald', 'short', 'medium', 'long', 'braid', 'mohawk', 'bun'];
export const OUTFIT_TOPS = ['tunic', 'leatherVest', 'furWrap'];
export const OUTFIT_LEGS = ['pants', 'shorts', 'skirt'];
export const OUTFIT_ACCESSORIES = ['none', 'belt', 'cape', 'shoulderPad'];

export function defaultSpec() {
  return {
    version: SPEC_VERSION,
    seed: 12345,
    body: {
      height: 1.0,
      build: 1.0,
      proportions: { head: 1, torso: 1, legs: 1, arms: 1 },
      colors: {
        skin: '#c9a07a',
        hair: '#3b2a1e',
        eyes: '#4a7fb5',
        outfitPrimary: '#6b4f35',
        outfitSecondary: '#a89a7c'
      }
    },
    face: {
      eyes: { shape: 'round', size: 1, spacing: 1 },
      eyebrows: { shape: 'none', angle: 0 },
      nose: { shape: 'none' },
      mouth: { shape: 'neutral' },
      ears: { shape: 'none' },
      beard: { shape: 'none' }
    },
    hair: { style: 'short', color: '#3b2a1e' },
    outfit: { top: 'tunic', legs: 'pants', accessory: 'none' },
    animations: { walk: true, idle: true, face: true }
  };
}

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function isStr(v) {
  return typeof v === 'string' && v.length > 0;
}

// Deep merge: values from `src` override `base` only when type-valid.
function deepMerge(base, src) {
  const out = {};
  for (const key of Object.keys(base)) {
    const b = base[key];
    const s = isObj(src) ? src[key] : undefined;
    if (isObj(b)) {
      out[key] = deepMerge(b, s);
    } else if (typeof b === 'number') {
      out[key] = isNum(s) ? s : b;
    } else if (typeof b === 'boolean') {
      out[key] = typeof s === 'boolean' ? s : b;
    } else if (typeof b === 'string') {
      out[key] = isStr(s) ? s : b;
    } else {
      out[key] = s === undefined ? b : s;
    }
  }
  return out;
}

function clampNum(v, min, max) {
  if (!isNum(v)) return v;
  return Math.min(max, Math.max(min, v));
}

function isHex(v) {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
}

export function validateSpec(obj) {
  const base = defaultSpec();
  const src = isObj(obj) ? obj : {};
  const spec = deepMerge(base, src);

  spec.version = SPEC_VERSION;
  spec.seed = isNum(spec.seed) ? Math.floor(spec.seed) : base.seed;

  // Body scalars clamped to sane ranges.
  spec.body.height = clampNum(spec.body.height, 0.5, 2.0);
  spec.body.build = clampNum(spec.body.build, 0.5, 2.0);
  spec.body.proportions.head = clampNum(spec.body.proportions.head, 0.5, 2.0);
  spec.body.proportions.torso = clampNum(spec.body.proportions.torso, 0.5, 2.0);
  spec.body.proportions.legs = clampNum(spec.body.proportions.legs, 0.5, 2.0);
  spec.body.proportions.arms = clampNum(spec.body.proportions.arms, 0.5, 2.0);

  // Colors must be valid hex strings, else fall back to defaults.
  const dc = base.body.colors;
  for (const key of Object.keys(dc)) {
    if (!isHex(spec.body.colors[key])) spec.body.colors[key] = dc[key];
  }
  if (!isHex(spec.hair.color)) spec.hair.color = spec.body.colors.hair;

  // Face enums: fall back when unknown value.
  if (!EYE_SHAPES.includes(spec.face.eyes.shape)) spec.face.eyes.shape = 'round';
  spec.face.eyes.size = clampNum(spec.face.eyes.size, 0.3, 3.0);
  spec.face.eyes.spacing = clampNum(spec.face.eyes.spacing, 0.3, 3.0);
  if (!BROW_SHAPES.includes(spec.face.eyebrows.shape)) spec.face.eyebrows.shape = 'none';
  if (!isNum(spec.face.eyebrows.angle)) spec.face.eyebrows.angle = 0;
  if (!NOSE_SHAPES.includes(spec.face.nose.shape)) spec.face.nose.shape = 'none';
  if (!MOUTH_SHAPES.includes(spec.face.mouth.shape)) spec.face.mouth.shape = 'neutral';
  if (!EAR_SHAPES.includes(spec.face.ears.shape)) spec.face.ears.shape = 'none';
  if (!BEARD_SHAPES.includes(spec.face.beard.shape)) spec.face.beard.shape = 'none';

  return spec;
}