// P5-Scenery T03 : forêt low-poly instancée autour de la clairière.
//
// Placement déterministe : mulberry32(seed) + rejection sampling polaire sur l'anneau
// [CLEARING_RADIUS+1 .. maxRadius], distance minimale entre arbres via grille de hachage spatial.
// Rendu : 1 InstancedMesh par variété × composant (trunk / foliage) = 6 draw calls pour 3 variétés.
// Vent : matériaux patchés par applyWind() (T02) ; l'attribute `aWindWeight` (T03) donne le profil
// de flexion (0 à la base, 1 au sommet du feuillage) ; la phase par instance est dérivée de la
// translation dans wind.js.

import * as THREE from 'three';
import { mulberry32 } from '../avatar/random.js';
import { SCENERY_SEED, CLEARING_RADIUS, PALETTE } from './config.js';
import { applyWind, setWind as setGlobalWind } from './wind.js';
import { buildTreeVariants, TREE_VARIANTS, VARIANT_WEIGHTS } from './trees.js';

// Nombre d'arbres à density = 1 (brief : ~150).
const MAX_TREES = 150;
const DEFAULT_MAX_RADIUS = 26;

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

// Tirage pondéré des variétés (VARIANT_WEIGHTS : round .5 / conifer .3 / spread .2).
function pickVariant(u) {
  let acc = 0;
  for (const v of TREE_VARIANTS) {
    acc += VARIANT_WEIGHTS[v];
    if (u < acc) return v;
  }
  return TREE_VARIANTS[TREE_VARIANTS.length - 1];
}

/**
 * Grille de hachage spatial 2D : test de distance minimale O(1) par candidat.
 */
class SpatialHash {
  constructor(cell) {
    this.cell = cell;
    this.map = new Map();
  }
  #key(ix, iz) {
    return ix * 73856093 ^ iz * 19349663;
  }
  /** @returns {boolean} true si un point déjà placé est à < minDist du candidat. */
  tooClose(x, z, minDist) {
    const c = this.cell;
    const ix = Math.floor(x / c);
    const iz = Math.floor(z / c);
    const d2 = minDist * minDist;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = this.map.get(this.#key(ix + dx, iz + dz));
        if (!bucket) continue;
        for (const p of bucket) {
          const ddx = p.x - x;
          const ddz = p.z - z;
          if (ddx * ddx + ddz * ddz < d2) return true;
        }
      }
    }
    return false;
  }
  add(x, z) {
    const c = this.cell;
    const key = this.#key(Math.floor(x / c), Math.floor(z / c));
    let bucket = this.map.get(key);
    if (!bucket) this.map.set(key, (bucket = []));
    bucket.push({ x, z });
  }
}

export class Forest {
  /**
   * @param {THREE.Scene} scene
   * @param {{seed?: number, density?: number, maxRadius?: number, minDistance?: number, heightAt?: (x,z)=>number}} [opts]
   *   density : multiplicateur 0..1 -> 0..MAX_TREES arbres.
   *   heightAt : (x,z) => y du sol (fourni par Terrain.heightAt) ; défaut 0.
   */
  constructor(scene, { seed = SCENERY_SEED, density = 1, maxRadius = DEFAULT_MAX_RADIUS, minDistance = 1.6, heightAt = null } = {}) {
    this._heightAt = heightAt;
    this.scene = scene;
    this.seed = seed >>> 0;
    this.maxRadius = maxRadius;
    this.minDistance = minDistance;
    this.density = 0;
    this.group = new THREE.Group();
    this.group.name = 'scenery-forest';
    this.meshes = []; // InstancedMesh (trunk + foliage par variété)
    this.materials = [];
    this.geometries = [];
    this.placements = []; // { x, y, z, variant, scale, rotY } — source de vérité déterministe
    scene.add(this.group);
    this.regenerate(density);
  }

  /** (Re)génère la forêt ; libère d'abord géométries/matériaux/meshes précédents. */
  regenerate(density = this.density) {
    this.#dispose();
    this.density = clamp01(density);
    const target = Math.round(MAX_TREES * this.density);
    if (target <= 0) return 0;

    const rng = mulberry32(this.seed);
    const variants = buildTreeVariants(rng);
    this.geometries = Object.values(variants).flatMap((v) => [v.trunk, v.foliage]);

    // Matériaux : style avatar (flatShading, roughness 0.9) + patch vent.
    // Trunk raide (stiffness élevé : amplitude réduite, flexion concentrée en haut) ;
    // feuillage plus souple.
    const trunkMat = new THREE.MeshStandardMaterial({ color: PALETTE.bark, flatShading: true, roughness: 0.9, metalness: 0 });
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.9, metalness: 0 });
    applyWind(trunkMat, { stiffness: 4, swayScale: 0.3 });
    applyWind(foliageMat, { stiffness: 2, swayScale: 0.7 });
    this.materials = [trunkMat, foliageMat];

    // --- Placement : échantillonnage polaire + rejet (distance minimale) ---
    const hash = new SpatialHash(this.minDistance);
    const r0 = CLEARING_RADIUS + 1;
    const r1 = this.maxRadius;
    const r0sq = r0 * r0;
    const r1sq = r1 * r1;
    const maxAttempts = target * 40 + 500;
    this.placements = [];
    const byVariant = {}; // variant -> [{x,y,z,scale,rotY}]
    for (const v of TREE_VARIANTS) byVariant[v] = [];

    for (let attempt = 0; attempt < maxAttempts && this.placements.length < target; attempt++) {
      const u = rng();
      // Rayon uniforme en surface : r = sqrt(lerp(r0², r1², u)).
      const r = Math.sqrt(r0sq + (r1sq - r0sq) * u);
      const a = rng() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (hash.tooClose(x, z, this.minDistance)) continue;
      hash.add(x, z);

      const variant = pickVariant(rng());
      const scale = 0.7 + rng() * 0.7;
      const rotY = rng() * Math.PI * 2;
      const y = this.heightAt(x, z);
      this.placements.push({ x, y, z, variant, scale, rotY });
      byVariant[variant].push({ x, y, z, scale, rotY });
    }

    // --- Instancing ---
    // Ombres du feuillage seulement si peu d'instances (coût shadow map ~ N × 3 cônes/boules) :
    // au-delà de 80 arbres, feuillage castShadow = false (trunks conservent leurs ombres).
    const foliageCastShadow = this.placements.length <= 80;
    const cFoliage = new THREE.Color();
    const cTrunk = new THREE.Color();
    const foliagePalette = PALETTE.foliage.map((h) => new THREE.Color(h));

    for (const variant of TREE_VARIANTS) {
      const list = byVariant[variant];
      if (!list.length) continue;
      const geo = variants[variant];

      const trunk = new THREE.InstancedMesh(geo.trunk, trunkMat, list.length);
      const foliage = new THREE.InstancedMesh(geo.foliage, foliageMat, list.length);
      for (const m of [trunk, foliage]) {
        m.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = true; // bounding sphere calculée après instancing
        m.name = `scenery-forest-${variant}`;
      }
      foliage.castShadow = foliageCastShadow;

      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const pos = new THREE.Vector3();
      const scl = new THREE.Vector3();
      const up = new THREE.Vector3(0, 1, 0);
      list.forEach((p, i) => {
        pos.set(p.x, p.y, p.z);
        q.setFromAxisAngle(up, p.rotY);
        scl.set(p.scale, p.scale, p.scale);
        m4.compose(pos, q, scl);
        trunk.setMatrixAt(i, m4);
        foliage.setMatrixAt(i, m4);

        // Teinte : couleur de palette + légère variation HSL déterministe (rng partagé).
        const base = foliagePalette[Math.floor(rng() * foliagePalette.length) % foliagePalette.length];
        cFoliage.copy(base).offsetHSL((rng() - 0.5) * 0.06, (rng() - 0.5) * 0.15, (rng() - 0.5) * 0.16);
        foliage.setColorAt(i, cFoliage);
        cTrunk.set(PALETTE.bark).offsetHSL(0, 0, (rng() - 0.5) * 0.12);
        trunk.setColorAt(i, cTrunk);
      });
      trunk.instanceMatrix.needsUpdate = true;
      foliage.instanceMatrix.needsUpdate = true;
      if (foliage.instanceColor) foliage.instanceColor.needsUpdate = true;
      if (trunk.instanceColor) trunk.instanceColor.needsUpdate = true;
      trunk.computeBoundingSphere();
      foliage.computeBoundingSphere();

      this.meshes.push(trunk, foliage);
      this.group.add(trunk, foliage);
    }
    return this.placements.length;
  }

  /** Hauteur du sol (déléguée au Terrain si fourni, sinon 0 : clairière plane). */
  heightAt(x, z) {
    return this._heightAt ? this._heightAt(x, z) : 0;
  }

  /** Relie le Forest au Terrain (y des arbres = terrain.heightAt). À appeler après création du Terrain. */
  bindTerrain(terrain) {
    this._heightAt = terrain.heightAt;
    this.regenerate(this.density);
    return this;
  }

  /** Relais pratique vers wind.js (uniforms globaux partagés par tous les matériaux patchés). */
  setWind({ strength, directionDeg, gust } = {}) {
    setGlobalWind({ strength, directionDeg, gust });
  }

  /** Nombre d'arbres effectivement placés. */
  get count() {
    return this.placements.length;
  }

  /** Hash FNV-1a 32 bits des matrices d'instance (déterminisme : même seed => même hash). */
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
      h ^= p.variant.charCodeAt(p.variant.length - 1);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  #dispose() {
    for (const m of this.meshes) {
      m.removeFromParent();
      m.dispose(); // libère les buffers d'instance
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