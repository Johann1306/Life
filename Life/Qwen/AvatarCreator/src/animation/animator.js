
/**
 * animator.js — Machine à états walk <-> idle pour l'avatar low-poly rigide.
 *
 * Le fondu entre deux clips dure ~0.4 s (easing smoothstep) et est piloté par
 * une horloge interne accumulant dt : la phase de chaque clip vient du temps
 * courant t, le fondu ne gère que l'amplitude du mélange.
 * Les positions de base des pivots sont mémorisées au premier update
 * (userData.basePos) et l'offset de pose leur est ajouté.
 */

import { getPivot } from '../avatar/rig.js';
import { walkPose, idlePose, blendPose, PIVOTS } from './clips.js';

const CLIPS = { walk: walkPose, idle: idlePose };
const FADE = 0.4; // durée de transition en secondes

const smoothstep = (x) => x * x * (3 - 2 * x);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const num = (o, f, d) => (o && typeof o[f] === 'number' ? o[f] : d);

export class Animator {
  constructor(root) {
    this.root = root;
    this._state = 'idle';
    this._from = 'idle';
    this._enabled = true;
    this._clock = 0;      // horloge interne (somme de dt)
    this._t0 = 0;         // instant de début du fondu courant
    this._pivots = new Map();
  }

  /** État courant : 'walk' | 'idle'. */
  get state() {
    return this._state;
  }

  setTarget(name) {
    if (!CLIPS[name] || name === this._state) return;
    this._from = this._state;
    this._state = name;
    this._t0 = this._clock;
  }

  toggle() {
    this.setTarget(this._state === 'walk' ? 'idle' : 'walk');
  }

  /** P4 : branche l'animator sur un nouvel avatar reconstruit (vide le cache de pivots). */
  setRoot(root) {
    this.root = root;
    this._pivots.clear();
  }

  /** P4 : active/désactive l'animation ; désactivée => pose de base figée. */
  setEnabled(on) {
    this._enabled = !!on;
    if (!this._enabled) this.#resetPose();
  }

  #resetPose() {
    for (const pivot of this._pivots.values()) {
      if (!pivot) continue;
      pivot.rotation.set(0, 0, 0);
      pivot.scale.set(1, 1, 1);
      const base = pivot.userData?.basePos;
      if (base) pivot.position.set(base.x, base.y, base.z);
    }
  }

  /** t = temps absolu (phase des clips), dt = pas de temps (horloge du fondu). */
  update(t, dt) {
    if (!this._enabled) { this.#resetPose(); return; }
    const step = typeof dt === 'number' && isFinite(dt) && dt > 0 ? dt : 0;
    this._clock += step;

    const k = smoothstep(clamp01((this._clock - this._t0) / FADE));
    const pose = k >= 1
      ? CLIPS[this._state](t)
      : blendPose(CLIPS[this._from](t), CLIPS[this._state](t), k);

    this._apply(pose);
    return pose;
  }

  _pivot(name) {
    if (this._pivots.has(name)) return this._pivots.get(name);
    const pivot = getPivot(this.root, name);
    this._pivots.set(name, pivot);
    return pivot;
  }

  _apply(pose) {
    for (const name of PIVOTS) {
      const pivot = this._pivot(name);
      if (!pivot) continue;
      const p = pose[name];

      pivot.rotation.set(num(p, 'rx', 0), num(p, 'ry', 0), num(p, 'rz', 0));
      pivot.scale.set(num(p, 'sx', 1), num(p, 'sy', 1), num(p, 'sz', 1));

      // Position de base mémorisée une seule fois, puis base + offset.
      if (!pivot.userData) pivot.userData = {};
      let base = pivot.userData.basePos;
      if (!base) {
        base = { x: pivot.position.x, y: pivot.position.y, z: pivot.position.z };
        pivot.userData.basePos = base;
      }
      pivot.position.set(
        base.x + num(p, 'px', 0),
        base.y + num(p, 'py', 0),
        base.z + num(p, 'pz', 0),
      );
    }
  }
}
