/**
 * Poses du stickman (T-008) : alias de Skeleton, fabriques (idle, bras levé)
 * et copie fraîche. Repère : hip = {0, 0}, y négatif vers le haut.
 *
 * Exemple :
 *   const p = armRaisedPose();
 *   sampleClip(clip, t, p); // écrit dans p, sans allocation
 */
import { SKELETON } from '../config/GameConfig';
import type { JointId } from '../config/GameConfig';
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
 * Copie articulation par articulation sans allouer (`dst` doit être pré-allouée).
 * @param src Source (jamais mutée).
 * @param dst Destination (mutée en place ; `squash recopié ou supprimé).
 */
export function copyPose(src: Pose, dst: Pose): void {
  for (const id of SKELETON.jointIds) {
    const d = dst[id];
    const s = src[id];
    d.x = s.x;
    d.y = s.y;
  }
  const sq = src.squash;
  if (sq === undefined) {
    delete dst.squash;
  } else if (dst.squash === undefined) {
    dst.squash = { x: sq.x, y: sq.y };
  } else {
    dst.squash.x = sq.x;
    dst.squash.y = sq.y;
  }
}

/**
 * Mélange linéaire de deux poses : `out = a + (b - a) * t` (V2.2).
 * @param a Pose « départ » (jamais mutée).
 * @param b Pose « arrivée » (jamais mutée).
 * @param t Facteur (0 = `a`, 1 = `b`, extrapolable au-delà pour l'overshoot).
 * @param out Destination optionnelle (mutée en place) ; sinon pose fraîche.
 * @returns `out` si fourni, sinon une nouvelle pose.
 */
export function lerpPose(a: Pose, b: Pose, t: number, out?: Pose): Pose {
  const dst = out ?? ({} as Pose);
  for (const id of SKELETON.jointIds) {
    const p = dst[id];
    const av = a[id];
    const bv = b[id];
    if (p === undefined) {
      dst[id] = { x: av.x + (bv.x - av.x) * t, y: av.y + (bv.y - av.y) * t };
    } else {
      p.x = av.x + (bv.x - av.x) * t;
      p.y = av.y + (bv.y - av.y) * t;
    }
  }
  const sa = a.squash;
  const sb = b.squash;
  if (sa === undefined || sb === undefined) {
    delete dst.squash;
  } else {
    setSquash(dst, sa.x + (sb.x - sa.x) * t, sa.y + (sb.y - sa.y) * t);
  }
  return dst;
}

/**
 * Fait tourner toutes les articulations d'une pose autour d'une articulation
 * pivot (V2.2, knockdown : rotation complète du corps).
 * @param pose Pose source (jamais mutée).
 * @param pivot Articulation servant de centre de rotation.
 * @param angle Angle en radians (sens trigonométrique standard, y vers le bas).
 * @param out Destination optionnelle (mutée en place) ; sinon pose fraîche.
 * @returns La pose tournée (squash conservé).
 */
export function rotatePose(pose: Pose, pivot: JointId, angle: number, out?: Pose): Pose {
  const dst = out ?? ({} as Pose);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const px = pose[pivot];
  const ox = px.x;
  const oy = px.y;
  for (const id of SKELETON.jointIds) {
    const p = dst[id];
    const dx = pose[id].x - ox;
    const dy = pose[id].y - oy;
    if (p === undefined) {
      dst[id] = { x: ox + dx * c - dy * s, y: oy + dx * s + dy * c };
    } else {
      p.x = ox + dx * c - dy * s;
      p.y = oy + dx * s + dy * c;
    }
  }
  const sq = pose.squash;
  if (sq === undefined) {
    delete dst.squash;
  } else {
    setSquash(dst, sq.x, sq.y);
  }
  return dst;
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
