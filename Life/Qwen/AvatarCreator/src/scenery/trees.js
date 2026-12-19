// P5-Scenery T03 : fabriques de géométries d'arbres low-poly (3 variétés).
//
// buildTreeGeometry(variant) -> { trunk, foliage, windWeight }
//   - trunk   : BufferGeometry (CylinderGeometry fusionné), attribute `aWindWeight` par sommet.
//   - foliage : BufferGeometry (1 à 3 IcosahedronGeometry / ConeGeometry fusionnés), `aWindWeight`.
//   - windWeight : Float32Array des poids du feuillage (0 à la base du feuillage -> 1 au sommet),
//     exposé pour tests/debug ; les poids réels sont aussi dans les attributes `aWindWeight`.
//
// Le poids de vent suit la hauteur locale de l'arbre : 0 à la base du trunk, ~0.2 en haut du trunk,
// 0.45 -> 1 dans le feuillage. Le vent (wind.js) décale horizontal proportionnellement à ce poids,
// donc la base reste plantée au sol.
//
// Toutes les géométries sont en espace "objet" : base du trunk à y = 0, axe +Y, Racine à l'origine
// (le Forest pose ensuite y = terrain.heightAt(x,z)).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const TREE_VARIANTS = ['round', 'conifer', 'spread'];

// Mélange pondéré du brief : feuillus rond 50%, conifère 30%, arbre étalé 20%.
export const VARIANT_WEIGHTS = { round: 0.5, conifer: 0.3, spread: 0.2 };

function range(rng, min, max) {
  return min + rng() * (max - min);
}

// --- Helpers de construction -------------------------------------------------

// Tronc : cylindre 6 côtés, base à y=0.
function trunkGeometry(rTop, rBottom, h, y = 0) {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, 6, 1, false);
  g.translate(0, y + h / 2, 0);
  return g;
}

// Boule feuillage low-poly (icosaédron subdivision 0) centrée en (x,y,z), éventuellement aplatie.
function blob(r, x, y, z, squash = 1) {
  const g = new THREE.IcosahedronGeometry(r, 0);
  if (squash !== 1) g.scale(1, squash, 1);
  g.translate(x, y, z);
  return g;
}

function cone(r, h, sides, y) {
  const g = new THREE.ConeGeometry(r, h, sides, 1, false);
  g.translate(0, y + h / 2, 0);
  return g;
}

// Fusionne une liste de géométries non indexées en UNE géométrie, puis ajoute `aWindWeight`
// d'après la hauteur y : w = wMin + (wMax - wMin) * (y / height)^curve.
function withWindWeight(geos, { height, wMin = 0, wMax = 1, curve = 1 }) {
  // mergeGeometries exige des attributs identiques ET une indexation homogène :
  // on dé-indexe les primitives indexées (Cylinder/Cone) avant fusion.
  const list = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  merged.computeVertexNormals(); // normales par face (géométrie non indexée)
  const pos = merged.attributes.position;
  const w = new Float32Array(pos.count);
  const h = height || 1;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, pos.getY(i) / h));
    w[i] = wMin + (wMax - wMin) * Math.pow(t, curve);
  }
  merged.setAttribute('aWindWeight', new THREE.BufferAttribute(w, 1));
  return { geometry: merged, weights: w };
}

// --- Variétés -----------------------------------------------------------------

// Feuillus rond : trunk court + 2-3 boules empilées (couronne globuleuse).
function roundTree(rng) {
  const trunkH = range(rng, 1.3, 1.7);
  const parts = [trunkGeometry(0.11, 0.18, trunkH)];
  const foliage = [];
  const baseR = range(rng, 0.7, 0.95);
  const n = rng() < 0.5 ? 2 : 3;
  let y = trunkH + baseR * 0.6;
  for (let i = 0; i < n; i++) {
    const r = baseR * (1 - i * 0.22);
    foliage.push(blob(r, range(rng, -0.12, 0.12), y, range(rng, -0.12, 0.12), 0.9));
    y += r * 1.05;
  }
  const top = y - baseR * 0.4;
  return { trunkH, top, foliageParts: foliage };
}

// Conifère : trunk fin + 3 cônes empilés (sapin).
function coniferTree(rng) {
  const trunkH = range(rng, 0.9, 1.3);
  const parts = [trunkGeometry(0.08, 0.14, trunkH)];
  const foliage = [];
  const sides = rng() < 0.5 ? 6 : 7;
  let y = trunkH - 0.15;
  let r = range(rng, 0.75, 1.0);
  for (let i = 0; i < 3; i++) {
    const h = range(rng, 1.1, 1.4) * (1 - i * 0.12);
    foliage.push(cone(r, h, sides, y));
    y += h * 0.62;
    r *= 0.72;
  }
  return { trunkH, top: y + 0.2, foliageParts: foliage };
}

// Arbre "paradis" étalé : trunk plus haut, couronne plate en 3 boules écartées.
function spreadTree(rng) {
  const trunkH = range(rng, 1.9, 2.4);
  const parts = [trunkGeometry(0.1, 0.2, trunkH)];
  const foliage = [];
  const r = range(rng, 0.55, 0.75);
  foliage.push(blob(r * 1.15, 0, trunkH + r * 0.5, 0, 0.55));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + range(rng, 0, 0.8);
    const d = range(rng, 0.55, 0.8);
    foliage.push(blob(r, Math.cos(a) * d, trunkH + range(rng, 0.1, 0.35), Math.sin(a) * d, 0.6));
  }
  return { trunkH, top: trunkH + r * 1.2, foliageParts: foliage };
}

const BUILDERS = { round: roundTree, conifer: coniferTree, spread: spreadTree };

/**
 * Géométrie d'un arbre (variété déterministe si rng fourni, sinon aléatoire par rng interne).
 * @param {'round'|'conifer'|'spread'} variant
 * @param {() => number} [rng] mulberry32(seed) : si absent, RNG non seedé (géométries non déterministes)
 * @returns {{trunk: THREE.BufferGeometry, foliage: THREE.BufferGeometry, windWeight: Float32Array, height: number}}
 */
export function buildTreeGeometry(variant = 'round', rng = Math.random) {
  const build = BUILDERS[variant] || roundTree;
  const { trunkH, top, foliageParts } = build(rng);

  const trunk = withWindWeight([trunkGeometry(0.1, 0.16, trunkH)], {
    height: top,
    wMin: 0,
    wMax: 0.2,
    curve: 2
  }).geometry;

  const foliageRes = withWindWeight(foliageParts, {
    height: top,
    wMin: 0.45,
    wMax: 1,
    curve: 1
  });

  return { trunk, foliage: foliageRes.geometry, windWeight: foliageRes.weights, height: top };
}

/**
 * Ensemble de géométries "prototypes" par variété (une seule forme par variété ; la variation
 * visuelle par instance vient de l'échelle/rotation/teinte, pas de N géométries).
 * @param {() => number} rng
 * @returns {Record<string, {trunk, foliage, height}>}
 */
export function buildTreeVariants(rng) {
  const out = {};
  for (const v of TREE_VARIANTS) {
    const g = buildTreeGeometry(v, rng);
    out[v] = { trunk: g.trunk, foliage: g.foliage, height: g.height };
  }
  return out;
}
