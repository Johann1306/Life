/**
 * Poses du stickman (T-008) : alias de Skeleton, fabriques (idle, bras levé)
 * et copie fraîche. Repère : hip = {0, 0}, y négatif vers le haut.
 *
 * Exemple :
 *   const p = armRaisedPose();
 *   sampleClip(clip, t, p); // écrit dans p, sans allocation
 */
import { SKELETON } from '../config/GameConfig';
import type { Skeleton } from './Skeleton';
import { defaultSkeleton } from './Skeleton';

/** Une pose = toutes les articulations d'un stickman (record typé par JointId). */
export type Pose = Skeleton;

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
