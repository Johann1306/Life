/**
 * Clips d'animation (T-008) : liste de keyframes {time (0..1), pose, easing}
 * échantillonnée par interpolation linéaire des articulations.
 *
 * Exemple :
 *   const clip = { keyframes: [
 *     { time: 0, pose: idlePose(), easing: easeInOutQuad },
 *     { time: 1, pose: armRaisedPose(), easing: easeInOutQuad },
 *   ] };
 *   sampleClip(clip, 0.5); // pose du milieu
 */
import { SKELETON } from '../config/GameConfig';
import { clamp, lerp } from '../core/Math';
import type { Pose } from './Pose';

/** Fonction d'accélération : u linéaire [0,1] → t courbe. */
export type Easing = (t: number) => number;

/** Keyframe d'un clip : temps normalisé, pose cible, easing vers la suivante. */
export type Keyframe = { time: number; pose: Pose; easing: Easing };

/** Clip : keyframes triées par temps croissant, première à 0, dernière à 1. */
export type Clip = { keyframes: readonly Keyframe[] };

/**
 * Échantillonne un clip au temps normalisé t : clamp dans [0,1], segment
 * [kf[i], kf[i+1]], u = (t - a.time)/(b.time - a.time), easing du keyframe
 * gauche appliqué à u, interpolation de chaque articulation. Les poses des
 * keyframes ne sont jamais mutées.
 * @param clip Clip à échantillonner (keyframes triées, 0 → 1).
 * @param t Temps normalisé (hors bornes : clampé).
 * @param out Pose de sortie optionnelle (mutée en place, identité conservée).
 * @returns `out` si fourni, sinon une pose fraîche.
 */
export function sampleClip(clip: Clip, t: number, out?: Pose): Pose {
  const kfs = clip.keyframes;
  const first = kfs[0];
  if (first === undefined) {
    throw new Error('sampleClip: clip vide');
  }
  const tt = clamp(t, 0, 1);

  // Segment [i, i+1] contenant tt (recherche linéaire ; dernier segment sinon).
  let i = 0;
  for (let k = 0; k < kfs.length - 1; k++) {
    const b = kfs[k + 1] as Keyframe;
    if (tt <= b.time) {
      i = k;
      break;
    }
  }
  const a = kfs[i] as Keyframe;
  const b = kfs[i + 1] as Keyframe;
  const u = b.time === a.time ? 1 : (tt - a.time) / (b.time - a.time);
  const e = a.easing(u);

  const target = out ?? ({} as Pose);
  // Squash/stretch : mélangé si les deux keyframes le portent, sinon neutre.
  const sa = a.pose.squash;
  const sb = b.pose.squash;
  if (sa !== undefined && sb !== undefined) {
    target.squash = { x: lerp(sa.x, sb.x, e), y: lerp(sa.y, sb.y, e) };
  } else {
    delete target.squash;
  }
  for (const id of SKELETON.jointIds) {
    const pa = a.pose[id];
    const pb = b.pose[id];
    const p = target[id];
    if (p === undefined) {
      target[id] = { x: lerp(pa.x, pb.x, e), y: lerp(pa.y, pb.y, e) };
    } else {
      p.x = lerp(pa.x, pb.x, e);
      p.y = lerp(pa.y, pb.y, e);
    }
  }
  return target;
}
