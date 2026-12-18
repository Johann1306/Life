/**
 * face.js — Animations procédurales de visage (P3), sans cléframes.
 *
 * Tout est déterministe à partir du seed (mulberry32) : même seed → même avatar,
 * mais le temps t est continu, donc les événements (clignement, saccade, parole)
 * sont tirés aléatoirement au fil de l'eau.
 *
 * À appeler APRÈS Animator.update dans la boucle : l'Animator écrit la rotation
 * du pivot 'head', FaceAnimator y ajoute son propre mouvement (additif).
 */

import { getPivot } from '../avatar/rig.js';
import { mulberry32 } from '../avatar/random.js';

const TAU = Math.PI * 2;
const lerp = (a, b, k) => a + (b - a) * k;

/** Tirage exponentiel : délai moyen `mean` secondes. */
function expDelay(rng, mean) {
  return -Math.log(1 - rng() * 0.999) * mean;
}

export class FaceAnimator {
  /** @param root avatar (Group 'root') @param spec AvatarSpec */
  constructor(root, spec) {
    this.root = root;
    this.spec = spec || null;
    this.enabled = !!(spec && spec.animations && spec.animations.face);
    this.clock = 0;

    const seed = spec && typeof spec.seed === 'number' ? spec.seed : 1;
    const rng = mulberry32((seed ^ 0x5bd1e995) >>> 0);
    this.rng = rng;

    // --- état clignement des yeux ---
    this._nextBlink = expDelay(rng, 3.0);
    this._blinkT = -1;          // < 0 : pas de clignement en cours
    this._blinkDur = 0.14;
    this._doubleBlink = false;  // occasionally two quick blinks
    this._blinkScale = 1;

    // --- état regard (saccades) ---
    this._nextSaccade = expDelay(rng, 2.2);
    this._gazeX = 0;            // position courante (-1..1)
    this._gazeTarget = 0;
    this._nextHeadTurn = expDelay(rng, 5.0);
    this._headYaw = 0;
    this._headYawTarget = 0;

    // --- état bouche (parole) ---
    this._nextTalk = expDelay(rng, 6.0);
    this._talkEnd = 0;          // fin de la rafale de parole (horloge interne)
    this._talkPhase = 0;

    // --- références de pièces (recherchées paresseusement) ---
    this._parts = new Map();
    this._base = new Map();
  }

  _get(name) {
    if (this._parts.has(name)) return this._parts.get(name);
    const p = getPivot(this.root, name);
    this._parts.set(name, p);
    return p;
  }

  /** Position de base d'un objet (mémorisée une fois). */
  _basePos(o) {
    if (!this._base.has(o)) {
      this._base.set(o, { x: o.position.x, y: o.position.y, z: o.position.z });
    }
    return this._base.get(o);
  }

  /** t = temps absolu (s), dt = pas (s). */
  update(t, dt) {
    const step = typeof dt === 'number' && isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    this.clock += step;
    const c = this.clock;
    const rng = this.rng;

    // Yeux absents (forme 'closed' a quand même des pivots ; si aucun, on sort).
    const eyeL = this._get('eyeL');
    const eyeR = this._get('eyeR');
    const hasEyes = !!(eyeL && eyeR);

    // ---- clignement : squash scale.y ----
    let blink = 1;
    if (hasEyes) {
      if (this._blinkT < 0 && c >= this._nextBlink) {
        this._blinkT = 0;
        this._doubleBlink = rng() < 0.15;
      }
      if (this._blinkT >= 0) {
        this._blinkT += step;
        const dur = this._doubleBlink ? this._blinkDur * 2.4 : this._blinkDur;
        const k = Math.min(1, this._blinkT / dur);
        // Enveloppe triangulaire lissée : 1 → 0.05 → 1.
        blink = Math.max(0.05, 1 - Math.sin(k * Math.PI) * 0.95);
        if (this._blinkT >= dur) {
          this._blinkT = -1;
          this._nextBlink = c + expDelay(rng, 3.0);
        }
      }
      eyeL.scale.y = blink;
      eyeR.scale.y = blink;
    }

    // ---- regard : saccades horizontales lissées ----
    if (hasEyes && this.enabled) {
      if (c >= this._nextSaccade) {
        this._gazeTarget = rng() * 2 - 1;
        this._nextSaccade = c + expDelay(rng, 2.2);
      }
      this._gazeX = lerp(this._gazeX, this._gazeTarget, 1 - Math.exp(-step * 12));
      // Décale les yeux sur la face (en unités du groupe 'face', déjà scalées).
      const gx = this._gazeX * 0.06;
      for (const e of [eyeL, eyeR]) {
        const b = this._basePos(e);
        e.position.x = b.x + gx;
      }
    }

    // ---- tête : micro-rotation + saccades de tournure ----
    const head = this._get('head');
    if (head) {
      // Respiration/tournoiement lents, incommensurables.
      const nod = 0.03 * Math.sin(t * 0.9) + 0.015 * Math.sin(t * 0.37 + 1.0);
      const tilt = 0.04 * Math.sin(t * 0.53 + 0.7);
      head.rotation.x += nod;
      head.rotation.z += tilt;

      if (this.enabled) {
        if (c >= this._nextHeadTurn) {
          this._headYawTarget = (rng() * 2 - 1) * 0.35;
          this._nextHeadTurn = c + expDelay(rng, 5.0);
        }
        this._headYaw = lerp(this._headYaw, this._headYawTarget, 1 - Math.exp(-step * 6));
        head.rotation.y += this._headYaw;
      }
    }

    // ---- bouche : rafales de parole ----
    this._updateMouth(t, step, c);

    // ---- sourcils : expression lente ----
    this._updateBrows(t);
  }

  _updateMouth(t, step, c) {
    const mouth = this._get('mouth');
    if (!mouth) return;
    const b = this._basePos(mouth);
    const rng = this.rng;

    if (this.enabled && c >= this._nextTalk) {
      // Rafale de 0.8 à 2.5 s de "parole".
      this._talkEnd = c + 0.8 + rng() * 1.7;
      this._nextTalk = this._talkEnd + expDelay(rng, 5.0);
    }

    let open = 0;
    if (c < this._talkEnd) {
      // Syllabes : oscillation rapide (~6 Hz) modulée par une enveloppe lente.
      this._talkPhase += step * TAU * 6;
      const env = 0.5 + 0.5 * Math.sin(t * 3.1);
      open = (0.5 + 0.5 * Math.sin(this._talkPhase)) * (0.4 + 0.6 * env);
    }

    // Ouverture : étirement vertical + léger déplacement vers le bas.
    mouth.scale.y = 1 + open * 1.6;
    mouth.scale.x = 1 - open * 0.15;
    mouth.position.y = b.y - open * 0.012;
  }

  _updateBrows(t) {
    const browL = this._get('browL');
    const browR = this._get('browR');
    if (!browL || !browR) return;
    // Levée cyclique lente, opposée entre les deux sourcils.
    // Rotation de base (expression du spec) mémorisée une fois, puis base + lift.
    if (!browL.userData.baseRz) {
      browL.userData.baseRz = browL.rotation.z;
      browR.userData.baseRz = browR.rotation.z;
    }
    const lift = Math.sin(t * 0.7) * 0.08;
    browL.rotation.z = browL.userData.baseRz + lift;
    browR.rotation.z = browR.userData.baseRz - lift;
  }
}
