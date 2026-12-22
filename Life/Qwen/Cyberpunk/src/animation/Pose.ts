/**
 * Poses du stickman (T-008) : alias de Skeleton, fabriques (idle, bras levé)
 * et copie fraîche. Repère : hip = {0, 0}, y négatif vers le haut.
 *
 * Exemple :
 *   const p = armRaisedPose();
 *   sampleClip(clip, t, p); // écrit dans p, sans allocation
 */
import { SKELETON } from '../config/GameConfig';
import type { Skeleton, Squash } from './Skeleton';
import { defaultSkeleton } from './Skeleton';

/**
 * Une pose = toutes les articulations d'un stickman (record typé par JointId)
 * + squash/stretch global optionnel (`pose.squash`, absent = neutre).
 */
export type Pose = Skeleton;

/** Squash neutre ({1, 1}), partagé en lecture seule ; ne jamais muter. */
export const NEUTRAL_SQUASH: Squash = Object.freeze({ x: 1, y: 1 });

/**
 * Lit le squash/stretch d'une pose (neutre si absent).
 * @param pose Pose source.
 * @returns `pose.squash` si présent, sinon {@link NEUTRAL_SQUASH} (lecture seule).
 */
export function getSquash(pose: Pose): Squash {
  return pose.squash ?? NEUTRAL_SQUASH;
}

/**
 * Écrit le squash/stretch global d'une pose (muté en place).
 * @param pose Pose destination (mutée).
 * @param sx Échelle horizontale (1 = neutre).
 * @param sy Échelle verticale (1 = neutre).
 * @returns La pose (pour chaînage).
 */
export function setSquash(pose: Pose, sx: number, sy: number): Pose {
  if (pose.squash === undefined) {
    pose.squash = { x: sx, y: sy };
  } else {
    pose.squash.x = sx;
    pose.squash.y = sy;
  }
  return pose;
}

/**
 * Copie fraîche d'une pose (nouvel objet, chaque articulation dupliquée).
 * @param pose Pose source (jamais mutée).
 * @returns Nouveau pose, indépendante de la source.
 */
export function clonePose(pose: Pose): Pose {
  const out = {} as Pose;
  for (const id of SKELETON.jointIds) {
    const p = pose[id];
    out[id] = { x: p.x, y: p.y };
  }
  const sq = pose.squash;
  if (sq !== undefined) out.squash = { x: sq.x, y: sq.y };
  return out;
}

/**
 * Pose d'attente (idle) : la pose par défaut du squelette.
 * @returns Nouveau pose, indépendant des appels suivants.
 */
export function idlePose(): Pose {
  return defaultSkeleton();
}

/**
 * Pose « bras levé » : clone de l'idle avec les coudes et les mains levés
 * (y négatif = vers le haut), symétrique L/R.
 * @returns Nouveau pose, indépendant des appels suivants.
 */
export function armRaisedPose(): Pose {
  const pose = idlePose();
  pose.elbowL = { x: -0.35, y: -0.95 };
  pose.elbowR = { x: 0.35, y: -0.95 };
  pose.handL = { x: -0.28, y: -1.35 };
  pose.handR = { x: 0.28, y: -1.35 };
  return pose;
}
