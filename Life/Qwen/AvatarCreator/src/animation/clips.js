
/**
 * clips.js — Clips procéduraux purs (aucune dépendance, aucun état).
 *
 * Convention : rotations en radians (rx = balancier avant/arrière,
 * ry = torsion, rz = bascule latérale), positions en mètres, scales multiplicatifs.
 * Une pose est un objet { pivotName: { rx, ry, rz, px, py, pz, sx, sy, sz } }.
 * Pivots : root, hips, spine, chest, head, shoulderL/R, elbowL/R, legL/R, kneeL/R.
 * Les membres pendent vers -Y depuis leur pivot.
 */

const PIVOTS = [
  'root', 'hips', 'spine', 'chest', 'head',
  'shoulderL', 'shoulderR', 'elbowL', 'elbowR',
  'legL', 'legR', 'kneeL', 'kneeR',
];

const FIELDS = ['rx', 'ry', 'rz', 'px', 'py', 'pz', 'sx', 'sy', 'sz'];

const TAU = Math.PI * 2;
const STRIDE_HZ = 1.8;   // fréquence de foulée (pas par seconde)
const BREATH_HZ = 0.25;  // fréquence de respiration

/** Valeur par défaut d'un champ : rotations/positions = 0, scales = 1. */
const isScale = (f) => f.charCodeAt(0) === 115; // 's'

/** Construit une pose complète initialisée aux valeurs neutres. */
function makePose() {
  const pose = {};
  for (const name of PIVOTS) {
    const o = {};
    for (const f of FIELDS) o[f] = isScale(f) ? 1 : 0;
    pose[name] = o;
  }
  return pose;
}

/**
 * Marche : balancier des jambes en opposition, genoux fléchis uniquement
 * vers l'arrière, bras opposés, rebond vertical de hanches à 2x la foulée.
 */
export function walkPose(t) {
  const p = makePose();
  const ph = t * STRIDE_HZ * TAU;
  const s = Math.sin(ph);
  const bounce = Math.abs(Math.sin(ph)); // fréquence 2x la foulée

  // Jambes : balanciers sin opposés.
  p.legL.rx = 0.55 * s;
  p.legR.rx = -0.55 * s;

  // Genoux : demi-onde rectifiée, phase décalée, rx >= 0 (flexion arrière : tibia vers -Z).
  p.kneeL.rx = 0.9 * Math.max(0, Math.sin(ph - 0.7));
  p.kneeR.rx = 0.9 * Math.max(0, Math.sin(ph - 0.7 + Math.PI));

  // Bras : opposés aux jambes, coude légèrement fléchi en permanence.
  p.shoulderL.rx = -0.45 * s;
  p.shoulderR.rx = 0.45 * s;
  p.shoulderL.rz = 0.06;
  p.shoulderR.rz = -0.06;
  p.elbowL.rx = -0.25 - 0.2 * Math.max(0, s);
  p.elbowR.rx = -0.25 - 0.2 * Math.max(0, -s);

  // Bassin : rebond vertical + roll + torsion.
  p.hips.py = 0.035 * Math.sin(2 * ph);
  p.hips.rz = -0.06 * s;
  p.hips.ry = 0.12 * s;

  // Colonne : léger lean avant, contre-torsion par rapport au bassin.
  p.spine.rx = 0.05;
  p.spine.rz = 0.03 * s;
  p.spine.ry = -0.06 * s;
  p.chest.ry = -0.1 * s;
  p.chest.rx = 0.03;

  // Tête : roll et yaw résiduels.
  p.head.rz = 0.05 * s;
  p.head.ry = -0.07 * s;
  p.head.rx = 0.02 * Math.sin(2 * ph);

  return p;
}

/**
 * Repos : respiration du thorax (~0.25 Hz, amplitude 2%), micro-sway du
 * bassin, bras légèrement écartés et quasi fixes, tête quasi stable.
 */
export function idlePose(t, out = makePose()) {
  const p = out;
  const breath = Math.sin(t * BREATH_HZ * TAU);
  const sway = Math.sin(t * 0.35 * TAU);

  // Respiration : thorax + épaules très légèrement gonflés.
  const chest = 1 + 0.02 * breath;
  p.chest.sx = chest;
  p.chest.sy = chest;
  p.chest.sz = chest;
  p.chest.rx = 0.01 * breath;
  p.shoulderL.sy = 1 + 0.008 * breath;
  p.shoulderR.sy = 1 + 0.008 * breath;

  // Bassin : micro-sway latéral + respiration.
  p.hips.rz = 0.012 * sway;
  p.hips.py = 0.004 * breath;
  p.hips.ry = 0.01 * sway;

  // Colonne / tête quasi stables.
  p.spine.rx = 0.02;
  p.spine.rz = -0.006 * sway;
  p.head.ry = 0.03 * Math.sin(t * 0.17 * TAU);
  p.head.rx = 0.02 * Math.sin(t * 0.23 * TAU + 1.1);

  // Bras légèrement écartés, micro-mouvement désynchronisé.
  p.shoulderL.rz = 0.1;
  p.shoulderR.rz = -0.1;
  p.shoulderL.rx = -0.04 + 0.02 * Math.sin(t * 0.4 * TAU + 0.7);
  p.shoulderR.rx = -0.04 + 0.02 * Math.sin(t * 0.4 * TAU + 2.4);
  p.elbowL.rx = -0.18;
  p.elbowR.rx = -0.18;

  // Jambes quasi tendues, genoux à peine fléchis.
  p.legL.rx = 0.02;
  p.legR.rx = -0.02;
  p.kneeL.rx = 0.05;
  p.kneeR.rx = 0.05;

  return p;
}

/**
 * Interpolation linéaire sur l'union des pivots/champs.
 * Tout champ absent vaut 0 (rotation/position) ou 1 (scale).
 */
export function blendPose(a, b, k) {
  const w = k < 0 ? 0 : k > 1 ? 1 : k;
  const out = makePose();
  for (const name of PIVOTS) {
    const A = a && a[name];
    const B = b && b[name];
    const O = out[name];
    for (const f of FIELDS) {
      const d = isScale(f) ? 1 : 0;
      const av = A && typeof A[f] === 'number' ? A[f] : d;
      const bv = B && typeof B[f] === 'number' ? B[f] : d;
      O[f] = av + (bv - av) * w;
    }
  }
  return out;
}

export { PIVOTS, FIELDS };
