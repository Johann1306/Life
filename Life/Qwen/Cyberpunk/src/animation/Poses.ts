/**
 * Bibliothèque de poses exagérées (V2.2) : une silhouette lisible par move,
 * exprimée en **px écran** (repère hip = {0, 0}, y positif vers le bas,
 * « avant » du combattant = +x, le miroir gère le facing) puis convertie en
 * unités logiques via {@link SKELETON.px}.
 *
 * Chaque move expose 3 poses clés obligatoires ({@link MoveKeyPoses}) :
 * - `windup` : anticipation exagérée, corps enroulé (membres racornis vers le
 *   tronc, buste replié en arrière, squash horizontal) ;
 * - `strike` : extension maximale (dépasse la portée réelle, l'overshoot spring
 *   est ajouté par le clip) ;
 * - `recover` : retour amorti (intermédiaire entre `strike` et l'idle).
 *
 * Exemple :
 *   const poses = MOVE_KEY_POSES.jab;
 *   // clip : windup → strike (snap) → recover → idle
 */
import { SKELETON } from '../config/GameConfig';
import type { AttackMoveKey, JointId } from '../config/GameConfig';
import { lerpPose } from './Pose';
import type { Pose } from './Pose';
import { idlePose } from './Pose';
import { rotatePose } from './Pose';

export { idlePose };

/** Coordonnée en px écran : `[x, y]`, y positif vers le bas. */
export type Px = readonly [number, number];

/** px écran → unités logiques. */
const L = (v: number): number => v * SKELETON.px;

/**
 * Construit une pose depuis la pose par défaut en remplaçant les articulations
 * listées (coordonnées px écran) ; `squash` optionnel `[sx, sy]`.
 * @param over Remplacements d'articulations (clés de {@link JointId}).
 * @param squash Squash/stretch global `[sx, sy]` (absent = neutre).
 * @returns Nouvelle pose, indépendante des appels suivants.
 */
function mk(over: Partial<Record<JointId, Px>>, squash?: Px): Pose {
  const p = idlePose();
  for (const key of SKELETON.jointIds) {
    const v = over[key];
    if (v !== undefined) {
      p[key] = { x: L(v[0]), y: L(v[1]) };
    }
  }
  if (squash !== undefined) {
    if (p.squash === undefined) p.squash = { x: 1, y: 1 };
    p.squash.x = squash[0];
    p.squash.y = squash[1];
  }
  return p;
}

/**
 * Poses clés d'un move (V2.2) : les 3 poses obligatoires + la pose neutre de
 * retour (garde idle) utilisée comme dernière keyframe du clip.
 */
export type MoveKeyPoses = {
  /** Anticipation exagérée, corps enroulé. */
  readonly windup: Pose;
  /** Extension maximale (overshoot géré par le clip). */
  readonly strike: Pose;
  /** Retour amorti (intermédiaire strike → idle). */
  readonly recover: Pose;
  /** Pose neutre de fin de clip (garde idle). */
  readonly settle: Pose;
};

/** Facteur de racornissement des extrémités dans un windup (0 = inchangé). */
const COIL_TIP = 0.45;
/** Repli horizontal du buste en px (windup). */
const COIL_BACK_PX = 16;
/** Abaissement vertical du buste en px (windup). */
const COIL_DOWN_PX = 6;

/**
 * Pose d'anticipation exagérée dérivée d'une pose de strike : extrémités
 * racornies vers leurs coudes/genoux, buste replié en arrière et abaissé,
 * squash horizontal (corps « enroulé »).
 * @param strike Pose tendue du move.
 * @returns Nouveau pose de windup.
 */
function coil(strike: Pose): Pose {
  const p = lerpPose(strike, idlePose(), COIL_TIP);
  const dx = -L(COIL_BACK_PX);
  const dy = L(COIL_DOWN_PX);
  for (const id of ['head', 'neck', 'spine', 'shoulderL', 'shoulderR'] as const) {
    p[id].x += dx;
    p[id].y += dy;
  }
  // Les hanches restent à l'origine (ancrage au sol) ; on compresse en x.
  if (p.squash === undefined) p.squash = { x: 1, y: 1 };
  p.squash.x *= 0.88;
  p.squash.y *= 1.08;
  return p;
}

/**
 * Pose de retour amorti : intermédiaire entre la pose tendue et la garde idle.
 * @param strike Pose tendue du move.
 * @param t Facteur de retour vers l'idle (0.55 = légèrement au-delà du milieu).
 * @returns Nouveau pose.
 */
function damped(strike: Pose, t: number): Pose {
  const p = lerpPose(strike, idlePose(), t);
  if (p.squash === undefined) p.squash = { x: 1, y: 1 };
  p.squash.x = 1 + (p.squash.x - 1) * 0.3;
  p.squash.y = 1 + (p.squash.y - 1) * 0.3;
  return p;
}

/**
 * Poses de strike des 10 moves (V2.2), en px écran, « avant » = +x.
 * Proportions V2.1 : torse 52 (cou à -52), bras 2×26, jambes 2×34, pieds +68.
 */
const STRIKES: Readonly<Record<AttackMoveKey, Pose>> = {
  // Jab : bras avant tendu à hauteur du visage, buste projeté en avant.
  jab: mk({
    head: [26, -60], neck: [16, -52], spine: [6, -26],
    shoulderR: [24, -52], elbowR: [52, -54], handR: [88, -56],
    shoulderL: [-6, -52], elbowL: [-16, -34], handL: [2, -48],
    kneeL: [-18, 34], footL: [-30, 68], kneeR: [22, 34], footR: [34, 68],
  }, [1.08, 0.95]),

  // Croisé : rotation du buste, bras opposé qui traverse à hauteur du poitrail.
  cross: mk({
    head: [30, -58], neck: [20, -52], spine: [8, -26],
    shoulderR: [28, -50], elbowR: [58, -44], handR: [98, -40],
    shoulderL: [-8, -52], elbowL: [-28, -36], handL: [-18, -20],
    kneeL: [-22, 34], footL: [-34, 68], kneeR: [26, 34], footR: [40, 68],
  }, [1.12, 0.92]),

  // Uppercut : pose basse puis poing qui jaillit au-dessus de la tête.
  uppercut: mk({
    head: [4, -70], neck: [0, -40], spine: [0, -20],
    shoulderR: [16, -40], elbowR: [34, -58], handR: [46, -112],
    shoulderL: [-16, -40], elbowL: [-26, -14], handL: [-20, 16],
    kneeL: [-22, 26], footL: [-28, 68], kneeR: [26, 26], footR: [32, 68],
  }, [0.96, 1.1]),

  // Balayage : corps au sol, jambe balayée tendue devant, mains près du sol.
  sweep: mk({
    head: [-8, -28], neck: [-10, -20], spine: [-4, -8],
    shoulderR: [-14, -18], elbowR: [-34, 4], handR: [-44, 34],
    shoulderL: [6, -18], elbowL: [16, 8], handL: [30, 40],
    kneeR: [30, 50], footR: [96, 58], kneeL: [-16, 40], footL: [-30, 68],
  }, [1.15, 0.85]),

  // Pied élevé : appui sur une jambe, l'autre tendue haut devant, buste en arrière.
  highKick: mk({
    head: [-22, -62], neck: [-14, -52], spine: [-4, -26],
    shoulderR: [4, -52], elbowR: [-12, -40], handR: [-32, -28],
    shoulderL: [-26, -50], elbowL: [-46, -30], handL: [-58, -8],
    kneeR: [40, 0], footR: [90, -44], kneeL: [-6, 34], footL: [-10, 68],
  }, [0.94, 1.06]),

  // Roundhouse : corps penché à l'opposé, jambe circulaire haute, bras écartés.
  roundhouse: mk({
    head: [-32, -50], neck: [-24, -46], spine: [-8, -24],
    shoulderR: [-10, -46], elbowR: [-36, -56], handR: [-58, -72],
    shoulderL: [-32, -44], elbowL: [-52, -24], handL: [-68, -4],
    kneeR: [30, -20], footR: [82, -66], kneeL: [-14, 34], footL: [-26, 68],
  }, [1.06, 1.0]),

  // Dash attack : corps horizontal, deux poings en avant, jambes traînantes.
  dashAttack: mk({
    head: [46, -40], neck: [36, -44], spine: [16, -30],
    shoulderR: [38, -50], elbowR: [66, -46], handR: [96, -44],
    shoulderL: [30, -36], elbowL: [58, -28], handL: [88, -22],
    kneeL: [-20, 20], footL: [-52, 34], kneeR: [-10, 30], footR: [-46, 50],
  }, [1.2, 0.85]),

  // Saut attack : genou haut relevé, pied qui frappe vers le bas-avant, bras levés.
  jumpAttack: mk({
    head: [10, -64], neck: [4, -54], spine: [0, -28],
    shoulderR: [16, -54], elbowR: [30, -40], handR: [46, -28],
    shoulderL: [-16, -54], elbowL: [-34, -70], handL: [-42, -96],
    kneeL: [-20, 10], footL: [-30, 40], kneeR: [36, 4], footR: [74, 30],
  }, [1.0, 1.08]),

  // Spécial (projectile) : deux mains jointes devant le poitrail, stance large.
  projectile: mk({
    head: [18, -58], neck: [10, -52], spine: [2, -26],
    shoulderR: [20, -50], elbowR: [46, -44], handR: [80, -44],
    shoulderL: [-10, -52], elbowL: [8, -40], handL: [68, -36],
    kneeL: [-28, 34], footL: [-42, 68], kneeR: [24, 34], footR: [36, 68],
  }, [1.1, 0.9]),

  // Rush (super) : plongée horizontale extrême, deux poings, jambes étirées derrière.
  rushSuper: mk({
    head: [58, -34], neck: [46, -40], spine: [22, -28],
    shoulderR: [46, -48], elbowR: [76, -44], handR: [108, -40],
    shoulderL: [36, -34], elbowL: [66, -26], handL: [96, -16],
    kneeL: [-24, 10], footL: [-62, 20], kneeR: [-14, 26], footR: [-56, 44],
  }, [1.25, 0.8]),
};

/**
 * Les 3 poses clés (+ pose de fin) des 10 moves, construites une seule fois au
 * chargement du module.
 */
export const MOVE_KEY_POSES: Readonly<Record<AttackMoveKey, MoveKeyPoses>> = Object.freeze(
  Object.fromEntries(
    (Object.keys(STRIKES) as AttackMoveKey[]).map((key) => {
      const strike = STRIKES[key] as Pose;
      const settle = idlePose();
      return [key, Object.freeze({
        windup: coil(strike),
        strike,
        recover: damped(strike, 0.55),
        settle,
      })];
    }),
  ) as Record<AttackMoveKey, MoveKeyPoses>,
);

/**
 * Cycle de marche en 4 poses (V2.2) : contact avant, passing, contact inverse,
 * passing — avec bob du bassin (y du hip) et balancement des bras opposés.
 * @returns 4 poses, dans l'ordre du cycle.
 */
export function walkCyclePoses(): readonly Pose[] {
  const bob = (p: Pose, dyPx: number): Pose => {
    for (const id of ['hip', 'hipL', 'hipR', 'head', 'neck', 'spine', 'shoulderL', 'shoulderR'] as const) {
      p[id].y += L(dyPx);
    }
    return p;
  };

  // Contact avant : jambe avant tendue devant, jambe arrière derrière, bras opposés.
  const contactA = bob(mk({
    head: [6, -58], neck: [2, -52],
    shoulderL: [-14, -52], elbowL: [-26, -26], handL: [-18, 4],
    shoulderR: [14, -52], elbowR: [26, -30], handR: [22, -6],
    kneeL: [-16, 34], footL: [-34, 68], kneeR: [20, 32], footR: [34, 68],
  }), 2);

  // Passing : jambes rapprochées, bassin haut, bras au milieu.
  const passingA = bob(mk({
    head: [2, -62], neck: [0, -52],
    shoulderL: [-14, -52], elbowL: [-20, -28], handL: [-8, -2],
    shoulderR: [14, -52], elbowR: [20, -28], handR: [10, -2],
    kneeL: [-6, 32], footL: [-4, 66], kneeR: [8, 34], footR: [12, 68],
  }), -3);

  // Contact inverse : miroir avant/arrière des jambes.
  const contactB = bob(mk({
    head: [-6, -58], neck: [-2, -52],
    shoulderL: [-14, -52], elbowL: [-26, -30], handL: [-22, -6],
    shoulderR: [14, -52], elbowR: [26, -26], handR: [18, 4],
    kneeL: [-20, 32], footL: [-34, 68], kneeR: [16, 34], footR: [-16, 34],
  }), 2);
  // Pied arrière en appui (le pied avant lève pendant le passing suivant).
  contactB.footR = { x: L(12), y: L(58) };

  // Passing inverse : léger contre-temps (bras et bassin inversés).
  const passingB = bob(mk({
    head: [-2, -61], neck: [0, -52],
    shoulderL: [-14, -52], elbowL: [-20, -28], handL: [-10, -2],
    shoulderR: [14, -52], elbowR: [20, -28], handR: [8, -2],
    kneeL: [-8, 34], footL: [-12, 68], kneeR: [6, 32], footR: [4, 66],
  }), -2);

  return Object.freeze([contactA, passingA, contactB, passingB]);
}

/**
 * Pose de garde (idle / block) : avant-bras levés devant le visage.
 * @param up `true` : garde haute (mains au visage) ; `false` : garde basse.
 * @returns Nouveau pose (la tête reste à sa position par défaut : l'idle ne
 *   doit pas faire bouger la tête, cf. tests Stickman).
 */
export function guardPose(up: boolean): Pose {
  return mk(up
    ? {
        elbowL: [-24, -4], elbowR: [24, -4], handL: [-6, -20], handR: [6, -20],
        kneeL: [-20, 34], kneeR: [20, 34],
      }
    : {
        elbowL: [-26, -18], elbowR: [24, -18], handL: [-20, 6], handR: [20, 6],
        kneeL: [-14, 34], kneeR: [14, 34],
      });
}

/**
 * Pose de saut : jambes repliées, bras levés en V, corps allongé.
 * @returns Nouveau pose.
 */
export function jumpPose(): Pose {
  return mk({
    head: [4, -66], neck: [2, -56], spine: [0, -28],
    shoulderL: [-18, -56], elbowL: [-36, -72], handL: [-44, -98],
    shoulderR: [18, -56], elbowR: [36, -72], handR: [44, -98],
    kneeL: [-26, 8], footL: [-34, 40], kneeR: [26, 8], footR: [34, 40],
  }, [0.96, 1.06]);
}

/** Pose d'atterrissage : accroupi profond, squash horizontal fort. */
export function landingPose(): Pose {
  return mk({
    head: [6, -26], neck: [4, -18], spine: [2, -6],
    shoulderL: [-18, -16], elbowL: [-30, 10], handL: [-26, 36],
    shoulderR: [18, -16], elbowR: [30, 10], handR: [26, 36],
    kneeL: [-30, 30], footL: [-34, 68], kneeR: [30, 30], footR: [34, 68],
  }, [1.3, 0.72]);
}

/**
 * Pose d'hitstun : tête rejetée en arrière, bras ballants, buste creusé.
 * @param amount Intensité (0 = garde, 1 = pose exagérée).
 * @returns Nouveau pose.
 */
export function hitstunPose(amount = 1): Pose {
  const p = lerpPose(idlePose(), mk({
    head: [-40, -50], neck: [-28, -46], spine: [-12, -22],
    shoulderL: [-44, -44], shoulderR: [-4, -44],
    elbowL: [-56, -16], elbowR: [8, -16], handL: [-52, 16], handR: [18, 16],
    kneeL: [-30, 34], footL: [-44, 68], kneeR: [26, 34], footR: [30, 68],
  }, [0.94, 1.04]), amount);
  return p;
}

/**
 * Pose de knockdown : corps à plat, rotation complète autour du bassin.
 * @param angle Angle de rotation du corps en radians (π/2 = à plat sur le dos).
 * @returns Nouveau pose.
 */
export function knockdownPose(angle = Math.PI / 2): Pose {
  return rotatePose(hitstunPose(1), 'hip', angle);
}

/**
 * Pose de KO : corps au sol (sur le dos), membres écartés.
 * @returns Nouveau pose.
 */
export function koPose(): Pose {
  return knockdownPose(Math.PI / 2 + 0.25);
}