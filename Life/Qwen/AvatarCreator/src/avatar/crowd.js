import * as THREE from 'three';
import { randomSpec } from './random.js';
import { buildAvatar } from './builder.js';
import { getPivot } from './rig.js';
import { idlePose, PIVOTS } from '../animation/clips.js';
import { FaceAnimator } from '../animation/face.js';

const PER_RING = 30;          // persos max par anneau concentrique
const GOLDEN = Math.PI * (3 - Math.sqrt(5)); // décalage angulaire entre anneaux

/**
 * Foule : N persos aléatoires disposés autour de l'origine (centre = perso
 * principal), chacun regardant le centre. <= PER_RING persos : un seul cercle
 * (rayon 3.5). Au-delà, un anneau concentrique par tranche de PER_RING, rayon
 * augmentant d'un écart constant (~densité linéaire du 1er cercle conservée)
 * et décalé angulairement (angle d'or) pour éviter l'alignement radial.
 * Idle animé via update(t), phase décalée par perso (hash de la seed).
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
    // Pivots précalculés par perso (résolus une fois à la génération) +
    // pose idle réutilisée (aucune allocation par frame).
    this._rigs = [];
    this._phases = [];
    this._faces = [];
    this._lastT = null;
    this._pose = idlePose(0);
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
    this._rigs.length = 0;
    this._phases.length = 0;
    this._faces.length = 0;
    this._lastT = null;
    for (let i = 0; i < this.count; i++) {
      const spec = randomSpec((this.seed + i * 7919) >>> 0);
      const avatar = buildAvatar(spec);

      // Disposition en anneaux concentriques : anneau r = floor(i / PER_RING).
      const ring = Math.floor(i / PER_RING);
      const idx = i % PER_RING;
      const ringCount = Math.min(PER_RING, this.count - ring * PER_RING);
      let angle, r;
      if (ring === 0) {
        // Anneau 0 : TOUJOURS 30 emplacements répartis sur 2π (pas angulaire
        // fixe 2π/PER_RING), quel que soit le total (dénominateur = min(count, 30)).
        // Avant, le dénominateur
        // était this.count -> quand le total dépassait 30, les 30 premiers se
        // collaient sur un arc de 2π*30/count. Pour count <= 30, on garde le
        // comportement d'origine (count persos sur tout le cercle).
        angle = (idx / Math.min(PER_RING, Math.max(1, this.count))) * Math.PI * 2 + 0.13;
        r = this.radius;
      } else {
        // Écart radial constant = pas angulaire du 1er cercle projeté en mètres
        // => densité linéaire identique d'un anneau à l'autre.
        r = this.radius * (1 + ring);
        angle = (idx / ringCount) * Math.PI * 2 + 0.13 + ring * GOLDEN;
      }
      const x = Math.sin(angle) * r;
      const z = Math.cos(angle) * r;
      avatar.position.set(x, 0, z);
      // Face vers +z par défaut -> on pivote pour regarder l'origine.
      avatar.rotation.y = Math.atan2(-x, -z);

      // Pivots idle résolus une fois ; phase dérivée d'un hash de la seed.
      const rig = new Array(PIVOTS.length);
      for (let k = 0; k < PIVOTS.length; k++) {
        const pivot = getPivot(avatar, PIVOTS[k]);
        if (pivot && !pivot.userData.basePos) {
          pivot.userData.basePos = { x: pivot.position.x, y: pivot.position.y, z: pivot.position.z };
        }
        rig[k] = pivot;
      }
      this._rigs.push(rig);
      this._phases.push((((this.seed ^ Math.imul(i + 1, 2654435761)) >>> 0) / 4294967296) * Math.PI * 2);

      // Animation de visage activée pour TOUS les persos de la foule (le spec
      // aléatoire peut la désactiver ; ici on force enabled). Même FaceAnimator
      // que le perso principal, avec sa propre RNG seedée par le spec -> déterministe.
      const face = new FaceAnimator(avatar, spec);
      face.enabled = true;
      this._faces.push(face);

      this.group.add(avatar);
    }
    return this.count;
  }

  /** Idle + visage de toute la foule à l'instant t (phase décalée par perso). */
  update(t) {
    const pose = this._pose;
    for (let i = 0; i < this._rigs.length; i++) {
      idlePose(t + this._phases[i], pose);
      const rig = this._rigs[i];
      for (let k = 0; k < PIVOTS.length; k++) {
        const pivot = rig[k];
        if (!pivot) continue;
        const p = pose[PIVOTS[k]];
        pivot.rotation.set(p.rx, p.ry, p.rz);
        pivot.scale.set(p.sx, p.sy, p.sz);
        const base = pivot.userData.basePos;
        pivot.position.set(base.x + p.px, base.y + p.py, base.z + p.pz);
      }
    }
    // Visages : après l'idle (qui écrit la rotation du pivot 'head' par set(),
    // le FaceAnimator y ajoute son mouvement de façon additive, comme pour le
    // perso principal). Pas d'allocation par frame : FaceAnimator réutilise ses
    // Maps internes ; dt dérivé de t pour son horloge interne d'événements.
    const dt = this._lastT === null ? 0 : Math.min(t - this._lastT, 0.1);
    this._lastT = t;
    for (let i = 0; i < this._faces.length; i++) {
      this._faces[i].update(t + this._phases[i], dt);
    }
  }
}
