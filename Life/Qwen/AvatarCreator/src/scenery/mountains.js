// T06 : chaîne de montagnes enneigées à l'horizon (2 anneaux de silhouettes low-poly).
//
// Choix fog (cf. brief T06) : option (b) — la fog de la scène est étendue à Fog(couleur, 25, 95)
// (voir config.js FOG_NEAR/FOG_FAR, utilisé par main.js et le select "Fond" du panneau).
// Raison : les montagnes ont `fog:false` (leur teinte atmosphérique est "peinte" dans les vertex
// colors : anneau lointain plus clair/bleuté). La fog de scène ne sert plus à noyer l'horizon mais
// seulement à donner de la profondeur au terrain/forêt sans former un mur opaque à 30 m.
//
// Géométrie : chaque pic = ConeGeometry(r, h, 5..7, 1, true) déformé (jitter déterministe hashé par
// position -> les sommets dupliqués d'une face à l'autre restent cohérents), fusionné MANUELLEMENT
// (concaténation de BufferGeometry non indexées) en UN seul mesh par anneau => 2 draw calls, 1 matériau
// MeshStandardMaterial({vertexColors, flatShading, fog:false}).
// Vertex colors : neige au-dessus d'une ligne de neige (par pic, en altitude monde), roche en dessous,
// teinte atmosphérique appliquée par anneau (lointain = lerp vers le bleu ciel bas).
// renderOrder -50 (après dôme -100, avant la scène), depthWrite true : occludées par forêt/terrain.

import * as THREE from 'three';
import { SCENERY_SEED, PALETTE } from './config.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = Math.imul(t ^ (t >>> 7), 61 | t);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Hash déterministe d'une position (quantifiée) -> jitter identique pour les sommets dupliqués.
function posHash(x, y, z, seed) {
  let h = Math.imul(Math.round(x * 50), 0x27d4eb2d) ^ Math.imul(Math.round(y * 50), 0x165667b1) ^ Math.imul(Math.round(z * 50), 0x9e3779b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Paramètres d'un anneau.
// radius : distance moyenne au centre ; hMin/hMax : hauteur des pics ; rMin/rMax : rayon de base des cônes ;
// count : nombre de pics ; snowAt : fraction de la hauteur au-dessus de laquelle c'est neige ;
// atmo : 0 (roche brute) -> 1 (teinte atmosphérique max vers le bleu ciel bas).
const RINGS = [
  { radius: 55, hMin: 8, hMax: 18, rMin: 7, rMax: 12, count: 30, snowAt: 0.55, atmo: 0.25, seedOff: 1 },
  { radius: 80, hMin: 14, hMax: 30, rMin: 10, rMax: 18, count: 30, snowAt: 0.5, atmo: 1.0, seedOff: 2 }
];

const BASE_Y = -3; // base enterrée sous le terrain (relief terrain ~ ±1.2 m)

function buildRing(spec, seed, cRock, cSnow, cAtmo) {
  const rng = mulberry32(seed + spec.seedOff * 7919);
  const geos = [];
  const tmp = new THREE.Color();
  const col = new THREE.Color();

  for (let i = 0; i < spec.count; i++) {
    // Angle : répartition régulière + jitter, pas de gap visible.
    const a = ((i + (rng() - 0.5) * 0.6) / spec.count) * Math.PI * 2;
    const rad = spec.radius + (rng() - 0.5) * 6;
    const h = spec.hMin + rng() * (spec.hMax - spec.hMin);
    const r = spec.rMin + rng() * (spec.rMax - spec.rMin);
    const sides = 5 + Math.floor(rng() * 3); // 5..7
    const snowLine = BASE_Y + h * (spec.snowAt + (rng() - 0.5) * 0.1);

    const cone = new THREE.ConeGeometry(r, h, sides, 1, true).toNonIndexed();
    const pos = cone.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const s = seed + i * 104729;

    for (let v = 0; v < pos.count; v++) {
      let x = pos.getX(v);
      let y = pos.getY(v);
      let z = pos.getZ(v);
      // Jitter horizontal hashé par position : les sommets partagés bougent ensemble (pas de fissure).
      const jx = posHash(x, y, z, s) - 0.5;
      const jy = posHash(x + 31.7, y, z - 11.3, s) - 0.5;
      const jz = posHash(x - 7.1, y + 3.9, z, s) - 0.5;
      const k = 1 + 0.35 * jx; // évasement radial variable
      x = x * k + jx * r * 0.25;
      z = z * k + jz * r * 0.25;
      y = y + jy * h * 0.12;

      // Couleur : neige au-dessus de la ligne (avec une marge bruitée), roche en dessous.
      const worldY = BASE_Y + y + h / 2; // y local du cône ∈ [-h/2, h/2] -> altitude monde (base à BASE_Y)
      const snowy = worldY > snowLine + (posHash(x, 0, z, s ^ 0x55) - 0.5) * h * 0.08;
      tmp.copy(snowy ? cSnow : cRock);
      // Perspective atmosphérique peinte : lerp vers la teinte bleutée du ciel bas.
      col.copy(tmp).lerp(cAtmo, spec.atmo * 0.45);
      colors[v * 3] = col.r;
      colors[v * 3 + 1] = col.g;
      colors[v * 3 + 2] = col.b;
    }

    cone.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    cone.rotateY(rng() * Math.PI * 2);
    cone.translate(Math.cos(a) * rad, BASE_Y + h / 2, Math.sin(a) * rad);
    geos.push(cone);
  }

  // Fusion manuelle : concaténation des positions/couleurs non indexées.
  const vCount = geos.reduce((n, g) => n + g.attributes.position.count, 0);
  const positions = new Float32Array(vCount * 3);
  const cols = new Float32Array(vCount * 3);
  let o = 0;
  for (const g of geos) {
    positions.set(g.attributes.position.array, o);
    cols.set(g.attributes.color.array, o);
    o += g.attributes.position.count * 3;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

export class Mountains {
  /**
   * @param {THREE.Scene} scene
   * @param {{seed?: number}} opts
   */
  constructor(scene, { seed = SCENERY_SEED } = {}) {
    this.scene = scene;
    this.seed = seed >>> 0;
    this.cRock = new THREE.Color(PALETTE.rock);
    this.cSnow = new THREE.Color(PALETTE.snow);
    this.cAtmo = new THREE.Color(PALETTE.skyBottom);

    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 1,
      metalness: 0,
      fog: false,
      side: THREE.FrontSide
    });
    this.material.userData.locked = true; // immunisé contre le patch "Matériaux" du panneau (si T07 le respecte)

    this.group = new THREE.Group();
    this.group.name = 'scenery-mountains';
    this.meshes = [];
    this.geometries = [];
    this.#build();
    scene.add(this.group);
  }

  #build() {
    for (const spec of RINGS) {
      const geo = buildRing(spec, this.seed, this.cRock, this.cSnow, this.cAtmo);
      const mesh = new THREE.Mesh(geo, this.material);
      mesh.renderOrder = -50;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.name = `mountains-ring-${spec.radius}`;
      this.meshes.push(mesh);
      this.geometries.push(geo);
      this.group.add(mesh);
    }
  }

  /** Régénération déterministe (même seed -> mêmes crêtes). */
  regenerate(seed = SCENERY_SEED) {
    for (const g of this.geometries) g.dispose();
    this.group.clear();
    this.meshes = [];
    this.geometries = [];
    this.seed = seed >>> 0;
    this.#build();
  }

  dispose() {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    this.geometries = [];
    this.meshes = [];
  }
}
