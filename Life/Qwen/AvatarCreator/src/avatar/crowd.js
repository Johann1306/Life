import * as THREE from 'three';
import { randomSpec } from './random.js';
import { buildAvatar } from './builder.js';

/**
 * Foule statique : N persos aléatoires disposés en cercle autour de l'origine
 * (centre = perso principal), chacun regardant vers le centre.
 * Le groupe est réutilisable : regenerate() vide et reconstruit.
 */
export class Crowd {
  constructor(scene, { count = 20, radius = 3.5, seed = 1234 } = {}) {
    this.scene = scene;
    this.count = count;
    this.radius = radius;
    this.seed = seed;
    this.group = new THREE.Group();
    this.group.name = 'crowd';
    scene.add(this.group);
  }

  #disposeGroup() {
    // Libère géométries/matériaux des persos précédents (builder en crée de propres).
    this.group.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry?.dispose();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) m?.dispose?.();
    });
    this.group.clear();
  }

  /** (Re)génère la foule. Seeds dérivés de this.seed : stables entre régénérations. */
  regenerate(count = this.count) {
    this.#disposeGroup();
    this.count = Math.max(0, Math.round(count));
    for (let i = 0; i < this.count; i++) {
      const spec = randomSpec((this.seed + i * 7919) >>> 0);
      const avatar = buildAvatar(spec);
      const angle = (i / Math.max(1, this.count)) * Math.PI * 2 + 0.13;
      const x = Math.sin(angle) * this.radius;
      const z = Math.cos(angle) * this.radius;
      avatar.position.set(x, 0, z);
      // Face vers +z par défaut -> on pivote pour regarder l'origine.
      avatar.rotation.y = Math.atan2(-x, -z);
      this.group.add(avatar);
    }
    return this.count;
  }
}
