/**
 * Animator (T-009) : lecture de clips avec blend entre deux clips, boucle,
 * vitesse et respiration procédurale. Aucun allocation par frame : les poses
 * internes (courante, blendFrom, scratch) sont allouées une seule fois.
 *
 * Sémantique de `update(dt)` (dt = {@link TIMING.fixedDt}, pas fixe) :
 * - l'horloge du clip avance de `dt * 60` frames ; t = frames * speed /
 *   (durationSec * 60) ; un clip bouclant wrap t dans [0,1), un clip
 *   non-bouclant clamp t à 1 et passe `finished` à `true` (pose figée) ;
 * - le clip est échantillonné via {@link sampleClip} puis mélangé avec la
 *   pose affichée au moment de `play()` (clone unique, pas par frame) avec
 *   w = easeInOutQuad(frames_blend / N) ; N <= 0 = pose instantanée ;
 * - la respiration (y += breathAmplitude * sin(2π * tSec * breathPeriodHz))
 *   est appliquée uniquement sur head, neck, shoulderL, shoulderR.
 *
 * Exemple d'usage — FSM du Fighter :
 *
 * ```ts
 * const anim = new Animator(); // buffer initialisé à idlePose()
 *
 * // IDLE → attaque : blend rapide (3 frames), clip non-bouclant.
 * if (attackPressed) {
 *   anim.playBlend(attackClip, attackClipDuration, false, 1, ANIMATION.transitionToAttack);
 * }
 * // Fin du clip non-bouclant → retour idle en 8 frames.
 * if (anim.finished) {
 *   anim.playBlend(idleClip, idleClipDuration, true, 1, ANIMATION.transitionToIdle);
 * }
 * // Boucle idle qui « respire » : play(idleClip, d, true, 1) puis update(dt).
 * anim.update(TIMING.fixedDt);
 * renderer.draw(anim.currentPose()); // buffer STABLE (même identité)
 * ```
 */
import type { JointId } from '../config/GameConfig';
import { ANIMATION, SKELETON, TIMING } from '../config/GameConfig';
import { easeInOutQuad } from '../core/Math';
import type { Clip } from './Clip';
import { sampleClip } from './Clip';
import type { Pose } from './Pose';
import { clonePose, idlePose } from './Pose';

/** Articulations touchées par la respiration procédurale. */
const BREATHING_JOINTS: readonly JointId[] = ['head', 'neck', 'shoulderL', 'shoulderR'];

/**
 * Copie articulation par articulation sans allouer (dst doit être pré-allouée).
 * @param src Source (jamais mutée).
 * @param dst Destination (mutée en place).
 */
function copyPose(src: Pose, dst: Pose): void {
  for (const id of SKELETON.jointIds) {
    const d = dst[id];
    const s = src[id];
    d.x = s.x;
    d.y = s.y;
  }
  copySquash(src, dst);
}

/**
 * Mélange `dst = lerp(from, to, w)` articulation par articulation, sans allouer.
 * @param dst Destination (mutée en place).
 * @param from Source « départ ».
 * @param to Source « arrivée ».
 * @param w Facteur (0 = `from`, 1 = `to`).
 */
function blendPose(dst: Pose, from: Pose, to: Pose, w: number): void {
  for (const id of SKELETON.jointIds) {
    const d = dst[id];
    const a = from[id];
    const b = to[id];
    d.x = a.x + (b.x - a.x) * w;
    d.y = a.y + (b.y - a.y) * w;
  }
  blendSquash(dst, from, to, w);
}

/**
 * Copie le squash/stretch de `src` vers `dst` (neutre si absent des deux).
 * @param src Source (jamais mutée).
 * @param dst Destination (mutée en place).
 */
function copySquash(src: Pose, dst: Pose): void {
  const s = src.squash;
  if (s === undefined) {
    delete dst.squash;
  } else if (dst.squash === undefined) {
    dst.squash = { x: s.x, y: s.y };
  } else {
    dst.squash.x = s.x;
    dst.squash.y = s.y;
  }
}

/**
 * Mélange linéairement le squash/stretch de deux poses vers `dst`.
 * @param dst Destination (mutée en place).
 * @param from Source « départ ».
 * @param to Source « arrivée ».
 * @param w Facteur (0 = `from`, 1 = `to`).
 */
function blendSquash(dst: Pose, from: Pose, to: Pose, w: number): void {
  const a = from.squash;
  const b = to.squash;
  if (a === undefined || b === undefined) {
    delete dst.squash;
    return;
  }
  if (dst.squash === undefined) {
    dst.squash = { x: 0, y: 0 };
  }
  dst.squash.x = a.x + (b.x - a.x) * w;
  dst.squash.y = a.y + (b.y - a.y) * w;
}

/** Lecteur d'animations : voir l'exemple en tête de fichier. */
export class Animator {
  /** Buffer retourné par {@link currentPose} (identité stable). */
  private readonly current: Pose;
  /** Pose affichée au moment du dernier `play()` (clone unique). */
  private readonly blendFrom: Pose;
  /** Pose échantillonnée du clip courant (scratch, réécrite chaque frame). */
  private readonly scratch: Pose;
  private clip: Clip | null = null;
  private durationSec = 0;
  private speed = 1;
  private looping = false;
  /** Frames écoulées du clip (dt * 60Hz cumulé). */
  private clipFrames = 0;
  /** Frames totales du blend courant (0 = instantané). */
  private blendTotal = 0;
  /** Frames écoulées du blend courant. */
  private blendElapsed = 0;
  /** Temps réel cumulé (secondes), pour la respiration. */
  private tSec = 0;
  private done = false;

  /**
   * @param initial Pose initiale ; si absente, buffer initialisé à
   *   {@link idlePose}. La pose fournie est clonée (jamais retenue telle quelle).
   */
  constructor(initial?: Pose) {
    const base: Pose = initial === undefined ? idlePose() : clonePose(initial);
    this.current = clonePose(base);
    this.blendFrom = clonePose(base);
    this.scratch = clonePose(base);
  }

  /**
   * Joue un clip avec le blend par défaut ({@link ANIMATION.defaultBlendFrames}
   * frames). Remet l'horloge du clip à zéro.
   * @param clip Clip à jouer (non vide).
   * @param durationSec Durée du clip en secondes (> 0).
   * @param loop `true` : t wrap dans [0,1) ; `false` : t clampé à 1 → `finished`.
   * @param speed Multiplicateur de vitesse (> 0).
   * @throws Error si `speed <= 0` ou `durationSec <= 0`.
   */
  play(clip: Clip, durationSec: number, loop: boolean, speed: number): void {
    this.playBlend(clip, durationSec, loop, speed, ANIMATION.defaultBlendFrames);
  }

  /**
   * Joue un clip avec un nombre de frames de blend explicite (ex.
   * {@link ANIMATION.transitionToAttack} / {@link ANIMATION.transitionToIdle}).
   * @param clip Clip à jouer (non vide).
   * @param durationSec Durée du clip en secondes (> 0).
   * @param loop Boucle ou non (voir {@link play}).
   * @param speed Multiplicateur de vitesse (> 0).
   * @param frames Frames de blend ; <= 0 → pose instantanée (pas de blend).
   * @throws Error si `speed <= 0` ou `durationSec <= 0`.
   */
  playBlend(
    clip: Clip,
    durationSec: number,
    loop: boolean,
    speed: number,
    frames: number,
  ): void {
    if (speed <= 0) {
      throw new Error('Animator: speed doit être strictement positif');
    }
    if (durationSec <= 0) {
      throw new Error('Animator: durationSec doit être strictement positif');
    }
    copyPose(this.current, this.blendFrom);
    this.clip = clip;
    this.durationSec = durationSec;
    this.speed = speed;
    this.looping = loop;
    this.clipFrames = 0;
    this.blendTotal = Math.max(0, frames);
    this.blendElapsed = 0;
    this.done = false;
  }

  /**
   * Avance l'animation d'un pas de simulation : horloge du clip, échantillonnage,
   * blend easeInOutQuad, respiration procédurale. Aucune allocation.
   * @param dt Pas de temps en secondes (typiquement `TIMING.fixedDt`).
   */
  update(dt: number): void {
    if (this.clip !== null) {
      this.clipFrames += dt * TIMING.fixedStepHz;
      const raw = (this.clipFrames * this.speed) / (this.durationSec * TIMING.fixedStepHz);
      const t = this.looping ? raw % 1 : Math.min(raw, 1);
      if (!this.looping && raw >= 1) this.done = true;
      sampleClip(this.clip, t, this.scratch);
    }
    this.tSec += dt;

    this.blendElapsed += dt * TIMING.fixedStepHz;
    if (this.blendTotal <= 0) {
      copyPose(this.scratch, this.current);
    } else {
      const w = easeInOutQuad(Math.min(this.blendElapsed / this.blendTotal, 1));
      if (w >= 1) {
        copyPose(this.scratch, this.current);
      } else {
        blendPose(this.current, this.blendFrom, this.scratch, w);
      }
    }

    const breath = ANIMATION.breathAmplitude
      * Math.sin(2 * Math.PI * this.tSec * ANIMATION.breathPeriodHz);
    for (const id of BREATHING_JOINTS) {
      this.current[id].y += breath;
    }
  }

  /**
   * Pose courante. ATTENTION : buffer interne STABLE (même identité entre les
   * `update()`), muté en place ; ne pas le stocker long terme sans
   * {@link clonePose}.
   * @returns Pose courante (jamais un nouvel objet).
   */
  currentPose(): Pose {
    return this.current;
  }

  /** `true` si un clip est en cours de lecture et non terminé. */
  get isPlaying(): boolean {
    return this.clip !== null && !this.done;
  }

  /**
   * `true` si le clip non-bouclant courant a atteint t = 1 (pose figée).
   * Toujours `false` pour un clip bouclant ou avant tout `play()`.
   */
  get finished(): boolean {
    return this.done;
  }
}