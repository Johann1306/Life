import * as THREE from 'three';
import { SCENERY_SEED, CLEARING_RADIUS, GROUND_SIZE, PALETTE } from './config.js';

// --- Bruit value-noise déterministe (hash de grille entier, sans bibliothèque) ---

function hash2(ix, iz, seed) {
  // Hash entier mixé (imul) -> [0,1)
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iz, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function valueNoise(x, z, seed) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  const top = a + (b - a) * sx;
  const bottom = c + (d - c) * sx;
  return top + (bottom - top) * sz; // [0,1]
}

// Relief cible (~1.2 m) atteint vers 25 m de l'origine.
const RELIEF_MAX = 1.2;
const RELIEF_FULL = 25;

export class Terrain {
  constructor(scene, { seed = SCENERY_SEED } = {}) {
    this.seed = seed >>> 0;
    this.group = new THREE.Group();
    this.group.name = 'scenery-terrain';

    // Bruit 2 octaves : fréquence 0.12 + 0.31, centré sur [-1,1].
    const noise = (x, z) => {
      const n =
        valueNoise(x * 0.12, z * 0.12, this.seed) +
        0.5 * valueNoise(x * 0.31, z * 0.31, this.seed ^ 0x5f356495);
      return (n / 1.5) * 2 - 1;
    };

    // Contrat public : hauteur pure du terrain, réutilisée par les tâches suivantes.
    this.heightAt = (x, z) => {
      const r = Math.hypot(x, z);
      if (r <= CLEARING_RADIUS) return 0; // clairière plane
      const mask = smoothstep(CLEARING_RADIUS, RELIEF_FULL, r);
      return mask * RELIEF_MAX * noise(x, z);
    };

    const geo = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE, 48, 48);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cLight = new THREE.Color(PALETTE.grassLight);
    const cDark = new THREE.Color(PALETTE.grassDark);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = this.heightAt(x, z);
      pos.setY(i, h);
      // Variation herbe claire/foncée selon le bruit (mélange déterministe).
      const mix = 0.5 + 0.5 * noise(x * 0.2 + 100, z * 0.2 - 50);
      c.copy(cDark).lerp(cLight, mix);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 1,
      metalness: 0
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.receiveShadow = true;
    this.group.add(this.mesh);

    scene.add(this.group);
  }

  dispose() {
    this.group.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}