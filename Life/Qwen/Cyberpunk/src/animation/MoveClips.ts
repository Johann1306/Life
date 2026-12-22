/**
 * Clips d'animation des moves et des états de locomotion (V2.2).
 *
 * Blending **non linéaire** par move :
 * - startup : sortie de pose rapide (ease-out cubic) puis **snap** sur la pose
 *   strike avec overshoot spring ({@link springOvershoot}, ~4 frames autour de
 *   l'impact, amplitude {@link ANIMATION.overshootAmount}) ;
 * - actif : pose strike tenue (deux keyframes au même temps → u forcé à 1) ;
 * - recovery : retour amorti (ease-out cubic) vers la garde idle.
 *
 * Les durées dérivent de {@link MOVE_CLIP_FRAMES} (frames à 60 Hz).
 *
 * Exemple :
 *   const set = MOVE_CLIPS.jab;
 *   animator.play(set.clip, set.durationSec, false, 1);
 */
import { ANIMATION, MOVE_CLIP_FRAMES, TIMING } from '../config/GameConfig';
import type { AttackMoveKey } from '../config/GameConfig';
import { easeInCubic, easeOutCubic, easeOutQuad, springOvershoot } from '../core/Math';
import type { Clip, Keyframe } from './Clip';
import type { Easing } from './Clip';
import { clonePose } from './Pose';
import type { Pose } from './Pose';
import { setSquash } from './Pose';
import { MOVE_KEY_POSES, guardPose, hitstunPose, idlePose, jumpPose, knockdownPose, koPose, landingPose, walkCyclePoses } from './Poses';
import type { MoveKeyPoses } from './Poses';

/** Clip prêt à jouer : sa timeline et sa durée (secondes). */
export type MoveClipSet = {
  /** Clip (keyframes triées, 0 → 1). */
  readonly clip: Clip;
  /** Durée en secondes (frames / {@link TIMING.fixedStepHz}). */
  readonly durationSec: number;
};

/** Easing linéaire (identité), partagé. */
const linear: Easing = (t: number) => t;

/**
 * Construit un clip 5 keyframes à partir de frames (60 Hz) et de poses.
 * @param frames Frames `{windup, strike, recovery}` (startup / actif / retour).
 * @param poses Poses clés du move.
 * @returns Clip set (timeline normalisée + durée en secondes).
 */
function buildMoveClip(
  frames: { readonly windup: number; readonly strike: number; readonly recovery: number },
  poses: MoveKeyPoses,
): MoveClipSet {
  const total = Math.max(1, frames.windup + frames.strike + frames.recovery);
  const durationSec = total / TIMING.fixedStepHz;
  // Pic d'overshoot à la frame d'impact, queue sur ~ANIMATION.overshootFrames.
  const peak = frames.windup / total;
  const tail = Math.min(ANIMATION.overshootFrames / total, 1 - peak);
  const spring: Easing = (t: number) => springOvershoot(t, ANIMATION.overshootAmount, peak, tail);

  const keyframes: readonly Keyframe[] = [
    { time: 0, pose: poses.windup, easing: spring },
    { time: peak, pose: poses.strike, easing: linear },
    { time: (frames.windup + frames.strike) / total, pose: poses.strike, easing: easeOutCubic },
    {
      time: Math.min(1, (frames.windup + frames.strike + frames.recovery * 0.55) / total),
      pose: poses.recover,
      easing: easeOutQuad,
    },
    { time: 1, pose: poses.settle, easing: linear },
  ];
  return { clip: { keyframes: Object.freeze(keyframes) }, durationSec };
}

/**
 * Clips des 10 moves (V2.2), construits une fois au chargement du module.
 */
export const MOVE_CLIPS: Readonly<Record<AttackMoveKey, MoveClipSet>> = Object.freeze(
  Object.fromEntries(
    (Object.keys(MOVE_KEY_POSES) as AttackMoveKey[]).map((key) => [
      key,
      buildMoveClip(MOVE_CLIP_FRAMES[key], MOVE_KEY_POSES[key]),
    ]),
  ) as Record<AttackMoveKey, MoveClipSet>,
);

/** États de locomotion / réaction disponibles ({@link LOCOMOTION_CLIPS}). */
export type LocomotionState = 'idle' | 'walk' | 'jump' | 'landing' | 'hitstun' | 'knockdown' | 'ko';

/**
 * Clip 2 poses (A → B) non bouclant ou bouclant, durée donnée en secondes.
 * @param a Pose de départ.
 * @param b Pose d'arrivée.
 * @param durationSec Durée en secondes.
 * @param loop Boucle (A → B → A) ou non.
 * @param easing Easing du segment A → B.
 * @returns Clip set.
 */
function twoPose(a: Pose, b: Pose, durationSec: number, loop: boolean, easing: Easing): MoveClipSet {
  const keyframes: readonly Keyframe[] = loop
    ? [
        { time: 0, pose: a, easing },
        { time: 0.5, pose: b, easing },
        { time: 1, pose: a, easing: linear },
      ]
    : [
        { time: 0, pose: a, easing },
        { time: 1, pose: b, easing: linear },
      ];
  return { clip: { keyframes: Object.freeze(keyframes) }, durationSec };
}

/**
 * Clips de locomotion et de réaction (V2.2) :
 * - `idle` : garde montante (ease-out cubic, rapide) / descendante (ease-in
 *   cubic, lente) — pas un sin simple ;
 * - `walk` : cycle 4 poses (contact, passing, contact inversé, passing) ;
 * - `jump` / `landing` : pose de saut puis accroupi amorti (squash) ;
 * - `hitstun` : tête en arrière, bras ballants ;
 * - `knockdown` : rotation complète du corps ;
 * - `ko` : corps au sol + rebond (squash oscillant).
 */
export const LOCOMOTION_CLIPS: Readonly<Record<LocomotionState, MoveClipSet>> = Object.freeze({
  idle: twoPose(guardPose(false), guardPose(true), ANIMATION.idleGuardSec, true, easeOutCubic),
  walk: {
    clip: {
      keyframes: Object.freeze(walkCyclePoses().map((pose, i, arr) => ({
        time: i / (arr.length - 1),
        pose,
        easing: easeOutQuad,
      })) as readonly Keyframe[]),
    },
    durationSec: ANIMATION.walkCycleSec,
  },
  jump: twoPose(landingPose(), jumpPose(), ANIMATION.jumpClipSec, false, easeOutCubic),
  landing: twoPose(landingPose(), idlePose(), ANIMATION.jumpClipSec, false, easeOutQuad),
  hitstun: twoPose(hitstunPose(1), idlePose(), ANIMATION.hitstunClipSec, false, easeOutCubic),
  knockdown: {
    clip: {
      keyframes: Object.freeze([
        { time: 0, pose: hitstunPose(1), easing: easeOutCubic },
        { time: 0.5, pose: knockdownPose(Math.PI / 2), easing: easeOutCubic },
        { time: 1, pose: koPose(), easing: linear },
      ] as readonly Keyframe[]),
    },
    durationSec: ANIMATION.knockdownClipSec,
  },
  ko: (() => {
    // Corps au sol + rebond : squash compressé → détendu → compressé → neutre.
    const ground = koPose();
    const bounce = clonePose(ground);
    setSquash(bounce, 0.94, 1.06);
    const settle = clonePose(ground);
    setSquash(settle, 1, 1);
    const keyframes: readonly Keyframe[] = [
      { time: 0, pose: ground, easing: easeInCubic },
      { time: 0.35, pose: bounce, easing: easeOutCubic },
      { time: 0.6, pose: ground, easing: easeInCubic },
      { time: 0.8, pose: bounce, easing: easeOutQuad },
      { time: 1, pose: settle, easing: linear },
    ];
    return { clip: { keyframes: Object.freeze(keyframes) }, durationSec: ANIMATION.koClipSec };
  })(),
});