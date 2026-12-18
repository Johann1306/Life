import { validateSpec } from './schema.js';
import {
  randomSkinTone,
  randomHairColor,
  randomEyeColor,
  randomOutfit
} from './palette.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function range(rng, min, max) {
  return min + rng() * (max - min);
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

const HAIR_STYLES = ['bald', 'short', 'medium', 'long', 'braid', 'mohawk', 'bun'];
const EYE_SHAPES = ['round', 'narrow', 'wide'];
const BROW_SHAPES = ['none', 'flat', 'angled', 'arched'];
const NOSE_SHAPES = ['none', 'small', 'hooked', 'broad'];
const MOUTH_SHAPES = ['neutral', 'smile', 'frown', 'open'];
const EAR_SHAPES = ['none', 'small', 'pointed'];
const BEARD_SHAPES = ['none', 'stubble', 'full'];
const TOPS = ['tunic', 'leatherVest', 'furWrap'];
const LEGS = ['pants', 'shorts', 'skirt'];
const ACCESSORIES = ['none', 'belt', 'cape', 'shoulderPad'];

export function randomSpec(seed) {
  const s = seed === undefined ? (Math.random() * 0xffffffff) >>> 0 : seed >>> 0;
  const rng = mulberry32(s);

  const skin = randomSkinTone(rng);
  const hair = randomHairColor(rng);
  const eyes = randomEyeColor(rng);
  const outfit = randomOutfit(rng);

  const spec = validateSpec({
    version: 1,
    seed: s,
    body: {
      height: range(rng, 0.85, 1.15),
      build: range(rng, 0.8, 1.3),
      proportions: {
        head: range(rng, 0.85, 1.2),
        torso: range(rng, 0.85, 1.25),
        legs: range(rng, 0.85, 1.2),
        arms: range(rng, 0.85, 1.15)
      },
      colors: {
        skin,
        hair,
        eyes,
        outfitPrimary: outfit.primary,
        outfitSecondary: outfit.secondary
      }
    },
    face: {
      eyes: {
        shape: pick(rng, EYE_SHAPES),
        size: range(rng, 0.8, 1.3),
        spacing: range(rng, 0.8, 1.2)
      },
      eyebrows: {
        shape: pick(rng, BROW_SHAPES),
        angle: range(rng, -0.5, 0.5)
      },
      nose: { shape: pick(rng, NOSE_SHAPES) },
      mouth: { shape: pick(rng, MOUTH_SHAPES) },
      ears: { shape: pick(rng, EAR_SHAPES) },
      beard: { shape: pick(rng, BEARD_SHAPES) }
    },
    hair: {
      style: pick(rng, HAIR_STYLES),
      color: hair
    },
    outfit: {
      top: pick(rng, TOPS),
      legs: pick(rng, LEGS),
      accessory: pick(rng, ACCESSORIES)
    },
    animations: {
      walk: rng() > 0.2,
      idle: true,
      face: rng() > 0.3
    }
  });

  return spec;
}