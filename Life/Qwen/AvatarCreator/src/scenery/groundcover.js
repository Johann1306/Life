// P5-Scenery T04 : couverture végétale basse (herbe, fleurs, buissons, rochers) instancée.
//
// 4 InstancedMesh au total (budget T04 : <= 5) :
//   - herbe    : 1 InstancedMesh de touffes (3 quads croisés 0.25 x 0.35, DoubleSide), teinte par instance.
//   - fleurs    : 1 InstancedMesh (tige cyl 3 côtés + tête icosaèdre fusionnés), couleur par instance
//                 (setColorAt) ; la tige porte une couleur de sommet verte (multipliée par la teinte).
//   - buissons  : 1 InstancedMesh (2-3 icosaèdes aplatis), préférence lisière de clairière.
//   - rochers   : 1 InstancedMesh (icosaèdes déformés), sans vent.
//
// Placement déterministe : mulberry32(seed + offset par type), regroupement en touffes/touches
// (pas de distribution uniforme pure), y = terrain.heightAt(x,z) - enfoncement.
// Vent (T02) : matériaux patchés par applyWind() ; `aWindWeight` par sommet (0 base -> 1 sommet).
// StaticDrawUsage : aucune mise à jour CPU par frame.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../avatar/random.js';
import { SCENERY_SEED, CLEARING_RADIUS, PALETTE } from './config.js';
import { applyWind } from './wind.js';

// Effectifs à density = 1 (brief T04).
const MAX_GRASS = 3000;
const MAX_FLOWERS = 500;
const MAX_BUSHES = 80;
const MAX_ROCKS = 30;

// Rayon maximal du tapis végétal (au-delà : sol nu / brouillard).
const COVER_MAX_RADIUS = 24;
// Herbe interdite dans le disque de la foule (brief) ; fleurs tolérées dès 3 m.
const GRASS_MIN_RADIUS = 4;
const FLOWER_MIN_RADIUS = 3;

// Couleurs de sommet de la fleur : tige verte, tête blanche (teintée par instanceColor).
const FLOWER_STEM_COLOR = new THREE.Color('#4e6b3f');
const FLOWER_HEAD_COLOR = new THREE.Color('#ffffff');

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

function range(rng, min, max) {
  return min + rng() * (max - min);
}

// --- Géométries prototypes (espace objet : base à y = 0, axe +Y) -----------------

function nonIndexed(geos) {
  return geos.map((g) => (g.index ? g.toNonIndexed() : g));
}

// Fusion + attribute `aWindWeight` par sommet : w = (y / height)^curve, borné [0,1].
function withWindWeight(geos, { height = 1, curve = 1 } = {}) {
  const list = nonIndexed(geos);
  for (const g of list) {
    // On retire d'éventuels attributs non partagés pour que mergeGeometries accepte.
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
  }
  const merged = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  merged.computeVertexNormals();
  const pos = merged.attributes.position;
  const w = new Float32Array(pos.count);
  const h = height || 1;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, pos.getY(i) / h));
    w[i] = Math.pow(t, curve);
  }
  merged.setAttribute('aWindWeight', new THREE.BufferAttribute(w, 1));
  return merged;
}

// Touffe d'herbe : 3 quads croisés (planes 0.25 x 0.35), base à y = 0.
function grassTuftGeometry() {
  const parts = [];
  const blades = 3;
  const w = 0.25;
  const h = 0.35;
  for (let i = 0; i < blades; i++) {
    const g = new THREE.PlaneGeometry(w, h, 1, 1);
    g.translate(0, h / 2, 0);
    g.rotateY((i / blades) * Math.PI);
    parts.push(g);
  }
  return withWindWeight(parts, { height: h, curve: 1 });
}

// Fleur : tige fine (cyl 3 segments) + tête (icosaèdre subdivision 0), couleur par sommet.
function flowerGeometry() {
  const stemH = 0.3;
  const stem = new THREE.CylinderGeometry(0.008, 0.014, stemH, 3, 1, false);
  stem.translate(0, stemH / 2, 0);
  const head = new THREE.IcosahedronGeometry(0.05, 0);
  head.translate(0, stemH + 0.035, 0);

  const list = nonIndexed([stem, head]);
  const merged = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  merged.computeVertexNormals();

  const pos = merged.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const w = new Float32Array(pos.count);
  const top = stemH + 0.085;
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // Tête (y > stemH) : blanc pur -> instanceColor donne la couleur de la fleur.
    // Tige : vert de palette (multiplié par la teinte : variation discrète, tige de 1-2 cm).
    const isHead = y > stemH - 0.01;
    c.copy(isHead ? FLOWER_HEAD_COLOR : FLOWER_STEM_COLOR);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
    w[i] = Math.min(1, Math.max(0, y / top));
  }
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setAttribute('aWindWeight', new THREE.BufferAttribute(w, 1));
  return merged;
}

// Buisson : 2-3 icosaèdes aplatis, base à y = 0.
function bushGeometry(rng) {
  const parts = [];
  const n = rng() < 0.5 ? 2 : 3;
  let y = 0.22;
  let r = 0.34;
  for (let i = 0; i < n; i++) {
    const g = new THREE.IcosahedronGeometry(r, 0);
    g.scale(1, 0.7, 1);
    g.translate(range(rng, -0.12, 0.12), y, range(rng, -0.12, 0.12));
    parts.push(g);
    y += r * 0.45;
    r *= 0.75;
  }
  return withWindWeight(parts, { height: y + r, curve: 1.5 });
}

// Rocher : icosaèdre déformé (jitter déterministe des sommets) et aplati.
function rockGeometry(rng) {
  const g = new THREE.IcosahedronGeometry(0.28, 0);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Jitter proportionnel à la longueur : les sommets partagés (dupliqués par toNonIndexed)
    // doivent recevoir le même décalage -> hash de la position d'origine.
    const s = 0.8 + 0.4 * hashPosition(v);
    v.multiplyScalar(s);
    pos.setXYZ(i, v.x, v.y * 0.6, v.z);
  }
  g.computeVertexNormals();
  g.translate(0, 0.12, 0);
  return g;
}

// Hash déterministe d'une position (pour jitter cohérent sur les sommets dupliqués).
function hashPosition(v) {
  let h = Math.imul(Math.round(v.x * 9973), 0x27d4eb2d) ^ Math.imul(Math.round(v.y * 9973), 0x165667b1) ^ Math.imul(Math.round(v.z * 9973), 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// --- Placement -----------------------------------------------------------------

// Centres de touffes : échantillonnage polaire uniforme en surface + distance minimale (rejet).
function clumpCenters(rng, target, { rMin, rMax, minDist, maxAttempts }) {
  const centers = [];
  const cell = Math.max(minDist, 0.5);
  const grid = new Map();
  const key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  const d2 = minDist * minDist;
  const r0sq = rMin * rMin;
  const r1sq = rMax * rMax;
  for (let i = 0; i < maxAttempts && centers.length < target; i++) {
    const r = Math.sqrt(r0sq + (r1sq - r0sq) * rng());
    const a = rng() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    let ok = true;
    const ix = Math.floor(x / cell);
    const iz = Math.floor(z / cell);
    for (let dx = -1; dx <= 1 && ok; dx++) {
      for (let dz = -1; dz <= 1 && ok; dz++) {
        const bucket = grid.get(`${ix + dx},${iz + dz}`);
        if (!bucket) continue;
        for (const p of bucket) {
          const ex = p.x - x;
          const ez = p.z - z;
          if (ex * ex + ez * ez < d2) {
            ok = false;
            break;
          }
        }
      }
    }
    if (!ok) continue;
    const k = key(x, z);
    let bucket = grid.get(k);
    if (!bucket) grid.set(k, (bucket = []));
    bucket.push({ x, z });
    centers.push({ x, z });
  }
  return centers;
}

// Membres d'une touffe : offsets gaussiens approximatifs (somme de 2 uniforms) dans `spread`.
function clumpMembers(rng, center, size, spread, { rMin, rMax }) {
  const out = [];
  for (let i = 0; i < size; i++) {
    const a = rng() * Math.PI * 2;
    const d = spread * (rng() + rng()) * 0.5; // ~triangulaire, centré sur 0
    let x = center.x + Math.cos(a) * d;
    let z = center.z + Math.sin(a) * d;
    // Repli dans l'anneau autorisé (le membre ne doit pas traverser le disque interdit).
    const r = Math.hypot(x, z);
    if (r < rMin) {
      const k = rMin / Math.max(r, 1e-4);
      x *= k;
      z *= k;
    } else if (r > rMax) {
      const k = rMax / r;
      x *= k;
      z *= k;
    }
    out.push({ x, z });
  }
  return out;
}

// --- Classe -----------------------------------------------------------------------

export class GroundCover {
  /**
   * @param {THREE.Scene} scene
   * @param {{seed?: number, density?: number, heightAt?: (x,z)=>number}} [opts]
   *   density : multiplicateur 0..1 -> 0..MAX_* instances par type.
   *   heightAt : (x,z) => y du sol (Terrain.heightAt) ; défaut 0.
   */
  constructor(scene, { seed = SCENERY_SEED, density = 1, heightAt = null } = {}) {
    this.scene = scene;
    this.seed = seed >>> 0;
    this._heightAt = heightAt;
    this.density = 0;
    this.group = new THREE.Group();
    this.group.name = 'scenery-groundcover';
    this.meshes = [];
    this.materials = [];
    this.geometries = [];
    this.counts = { grass: 0, flowers: 0, bushes: 0, rocks: 0 };
    this.placements = []; // { x, y, z, type, scale, rotY } — source de vérité déterministe
    scene.add(this.group);
    this.regenerate(density);
  }

  heightAt(x, z) {
    return this._heightAt ? this._heightAt(x, z) : 0;
  }

  /** Relie le GroundCover au Terrain (y = terrain.heightAt). À appeler après création du Terrain. */
  bindTerrain(terrain) {
    this._heightAt = terrain.heightAt;
    this.regenerate(this.density);
    return this;
  }

  /** (Re)génère la couverture ; libère d'abord géométries/matériaux/meshes précédents. */
  regenerate(density = this.density) {
    this.#dispose();
    this.density = clamp01(density);

    const rng = mulberry32(this.seed);
    // RNG dédiés par type (mulberry32(seed + offset)) : indépendants de l'ordre de génération.
    const rngGrass = mulberry32(this.seed + 0x1001);
    const rngFlower = mulberry32(this.seed + 0x2002);
    const rngBush = mulberry32(this.seed + 0x3003);
    const rngRock = mulberry32(this.seed + 0x4004);

    const grassGeo = grassTuftGeometry();
    const flowerGeo = flowerGeometry();
    const bushGeo = bushGeometry(rngBush);
    const rockGeo = rockGeometry.call({ seed: this.seed }, rngRock);
    this.geometries = [grassGeo, flowerGeo, bushGeo, rockGeo];

    // Matériaux : style avatar (flatShading, roughness 0.9) + patch vent (swayScale > arbres).
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      flatShading: true,
      roughness: 0.9,
      metalness: 0,
      side: THREE.DoubleSide
    });
    const flowerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      flatShading: true,
      roughness: 0.9,
      metalness: 0
    });
    const bushMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      flatShading: true,
      roughness: 0.9,
      metalness: 0
    });
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      flatShading: true,
      roughness: 0.9,
      metalness: 0
    });
    // Herbe souple : stiffness 1 (profil linéaire base->sommet), amplitude calibrée pour que la
    // touffe (0.35 m) se courbe de ~0.2 m à strength 1 sans tomber à l'horizontale.
    applyWind(grassMat, { stiffness: 1, swayScale: 0.6 });
    applyWind(flowerMat, { stiffness: 2, swayScale: 0.5 });
    applyWind(bushMat, { stiffness: 3, swayScale: 0.4 });
    // Rochers : pas de vent (matériau non patché).
    this.materials = [grassMat, flowerMat, bushMat, rockMat];

    this.placements = [];
    const grass = this.#buildInstances('grass', grassGeo, grassMat, this.#grassPlacements(rngGrass), {
      sink: 0.02,
      castShadow: false,
      scaleRange: [0.7, 1.3]
    });
    const flowers = this.#buildInstances('flowers', flowerGeo, flowerMat, this.#flowerPlacements(rngFlower), {
      sink: 0.02,
      castShadow: false,
      scaleRange: [0.8, 1.2],
      instanceColors: PALETTE.flowers
    });
    const bushes = this.#buildInstances('bushes', bushGeo, bushMat, this.#bushPlacements(rngBush), {
      sink: 0.06,
      castShadow: true,
      scaleRange: [0.7, 1.3],
      instanceColors: PALETTE.foliage
    });
    const rocks = this.#buildInstances('rocks', rockGeo, rockMat, this.#rockPlacements(rngRock), {
      sink: 0.08,
      castShadow: true,
      scaleRange: [0.6, 1.4]
    });
    this.meshes = [grass, flowers, bushes, rocks].filter(Boolean);
    this.counts = {
      grass: this.#countOf('grass'),
      flowers: this.#countOf('flowers'),
      bushes: this.#countOf('bushes'),
      rocks: this.#countOf('rocks')
    };
    return this.counts;
  }

  #countOf(type) {
    let n = 0;
    for (const p of this.placements) if (p.type === type) n++;
    return n;
  }

  // --- Placement par type (tous : anneau [rMin..rMax], regroupement en touffes) ---

  #grassPlacements(rng) {
    const target = Math.round(MAX_GRASS * this.density);
    if (target <= 0) return [];
    const centers = clumpCenters(rng, Math.ceil(target / 6) + 2, {
      rMin: GRASS_MIN_RADIUS,
      rMax: COVER_MAX_RADIUS,
      minDist: 0.9,
      maxAttempts: target * 6 + 400
    });
    const out = [];
    for (const c of centers) {
      const size = 3 + Math.floor(rng() * 7); // 3..9 brins par touffe
      for (const p of clumpMembers(rng, c, size, 0.55, { rMin: GRASS_MIN_RADIUS, rMax: COVER_MAX_RADIUS })) {
        if (out.length >= target) break;
        out.push(this.#makePlacement('grass', p.x, p.z));
      }
      if (out.length >= target) break;
    }
    return out;
  }

  #flowerPlacements(rng) {
    const target = Math.round(MAX_FLOWERS * this.density);
    if (target <= 0) return [];
    const centers = clumpCenters(rng, Math.ceil(target / 7) + 1, {
      rMin: FLOWER_MIN_RADIUS,
      rMax: COVER_MAX_RADIUS - 4,
      minDist: 1.3,
      maxAttempts: target * 8 + 400
    });
    const out = [];
    for (const c of centers) {
      const size = 5 + Math.floor(rng() * 5); // touffes de 5..9
      for (const p of clumpMembers(rng, c, size, 0.28, { rMin: FLOWER_MIN_RADIUS, rMax: COVER_MAX_RADIUS - 4 })) {
        if (out.length >= target) break;
        out.push(this.#makePlacement('flowers', p.x, p.z));
      }
      if (out.length >= target) break;
    }
    return out;
  }

  #bushPlacements(rng) {
    const target = Math.round(MAX_BUSHES * this.density);
    if (target <= 0) return [];
    const edge = Math.round(target * 0.8); // 80 % en lisière de clairière [4..8]
    const centers = [
      ...clumpCenters(rng, edge + 1, { rMin: GRASS_MIN_RADIUS, rMax: CLEARING_RADIUS + 3, minDist: 1.4, maxAttempts: 4000 }),
      ...clumpCenters(rng, target - edge + 1, { rMin: CLEARING_RADIUS + 3, rMax: COVER_MAX_RADIUS - 4, minDist: 2.5, maxAttempts: 2000 })
    ];
    const out = [];
    for (const c of centers) {
      if (out.length >= target) break;
      out.push(this.#makePlacement('bushes', c.x, c.z));
    }
    return out;
  }

  #rockPlacements(rng) {
    const target = Math.round(MAX_ROCKS * this.density);
    if (target <= 0) return [];
    const centers = clumpCenters(rng, target, {
      rMin: GRASS_MIN_RADIUS,
      rMax: COVER_MAX_RADIUS - 2,
      minDist: 1.2,
      maxAttempts: 2000
    });
    return centers.slice(0, target).map((c) => this.#makePlacement('rocks', c.x, c.z));
  }

  #makePlacement(type, x, z) {
    return { x, y: this.heightAt(x, z), z, type };
  }

  // --- Instancing ---

  #buildInstances(type, geometry, material, placements, { sink, castShadow, scaleRange, instanceColors = null }) {
    if (!placements.length) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
    mesh.name = `scenery-groundcover-${type}`;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = true;

    const rng = mulberry32(this.seed ^ 0x7e4d2c1b); // teintes/échelle/rotation : déterministes
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    const palette = instanceColors ? instanceColors.map((h) => new THREE.Color(h)) : null;

    placements.forEach((p, i) => {
      const scale = range(rng, scaleRange[0], scaleRange[1]);
      const rotY = rng() * Math.PI * 2;
      pos.set(p.x, p.y - sink, p.z);
      q.setFromAxisAngle(up, rotY);
      scl.set(scale, scale, scale);
      m4.compose(pos, q, scl);
      mesh.setMatrixAt(i, m4);

      if (palette) {
        c.copy(palette[Math.floor(rng() * palette.length) % palette.length]);
        c.offsetHSL((rng() - 0.5) * 0.05, (rng() - 0.5) * 0.12, (rng() - 0.5) * 0.14);
      } else {
        // Herbe : teinte verte variée (2-3 verts de PALETTE) autour du blanc (material.color).
        c.set(PALETTE.grassLight).lerp(new THREE.Color(PALETTE.grassDark), rng());
        c.offsetHSL((rng() - 0.5) * 0.04, 0, (rng() - 0.5) * 0.12);
      }
      mesh.setColorAt(i, c);
      p.scale = scale;
      p.rotY = rotY;
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    this.group.add(mesh);
    this.placements.push(...placements);
    return mesh;
  }

  /** Nombre total d'instances placées (tous types). */
  get count() {
    return this.placements.length;
  }

  /** Hash FNV-1a 32 bits des placements (déterminisme : même seed => même hash). */
  placementHash() {
    let h = 0x811c9dc5;
    const mix = (v) => {
      const b = new DataView(new Float32Array([v]).buffer);
      for (let i = 0; i < 4; i++) {
        h ^= b.getUint8(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
    };
    for (const p of this.placements) {
      mix(p.x); mix(p.y); mix(p.z); mix(p.scale); mix(p.rotY);
      h ^= p.type.charCodeAt(p.type.length - 1);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  #dispose() {
    for (const m of this.meshes) {
      m.removeFromParent();
      m.dispose(); // buffers d'instance
    }
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.meshes = [];
    this.geometries = [];
    this.materials = [];
    this.placements = [];
  }

  dispose() {
    this.#dispose();
    this.group.removeFromParent();
  }
}