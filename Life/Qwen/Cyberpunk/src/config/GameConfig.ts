/**
 * Configuration centralisée du jeu (T-003).
 * Toutes les constantes "tunables" (physique, combat, timings, rendu) sont
 * définies ici, en lecture seule (`as const`). Aucun autre module ne doit
 * définir de constante magique.
 */
import type { Vec2 } from '../core/Math';

/** Résolution logique du canvas (indépendante de l'échelle d'affichage). */
export const RESOLUTION = {
  width: 1280,
  height: 720,
} as const;

/** Boucle de simulation. */
export const TIMING = {
  /** Pas fixe de simulation en Hz. */
  fixedStepHz: 60,
  /** Durée d'une frame en secondes (1 / fixedStepHz). */
  fixedDt: 1 / 60,
  /** Clamp de l'accumulateur (anti "spiral of death") en secondes. */
  maxFrameTime: 0.25,
  /** Frames d'immobilisation (hitstop) sur coup porteur : [min, max]. */
  hitstop: [2, 4] as const,
  /** Frames d'immobilisation après un KO. */
  koFreeze: 45,
} as const;

/** Physique des combattants (unités : pixels et frames à 60 Hz). */
export const PHYSICS = {
  /** Gravité px/frame². */
  gravity: 0.9,
  /** Friction au sol (multiplicateur de vélocité par frame). */
  groundFriction: 0.75,
  /** Friction dans les airs. */
  airFriction: 0.96,
  /** Vitesse de marche vers l'avant px/frame. */
  walkSpeed: 4.5,
  /** Vitesse de marche arrière px/frame. */
  walkBackSpeed: 3,
  /** Vélocité initiale de saut px/frame (négative = vers le haut). */
  jumpVelocity: -17,
  /** Distance de séparation minimale entre deux fighters px. */
  pushOutDistance: 60,
  /** Facteur de correction du push-out (0..1). */
  pushOutFactor: 0.5,
  /** Fraction de la marche appliquée en l'air (contrôle aérien). */
  airControl: 0.6,
  /** Vitesse d'un rush (dash avant) px/frame. */
  rushSpeed: 12,
  /** Ordonnée du sol px. */
  groundY: 620,
  /** Murs latéraux px. */
  wallMargin: 40,
} as const;

/** Statistiques d'un combattant. */
export const FIGHTER = {
  /** Points de vie initiaux. */
  maxHealth: 100,
  /** Fraction des dégâts qui traverse le blocage (chip). */
  chipMultiplier: 0.2,
  /** Scale du stickman (hauteur ~1.8 unités logiques). */
  scale: 1,
} as const;

/**
 * Timings d'un coup, en frames à 60 Hz.
 * startup : frames avant que la hitbox ne soit active.
 * active : frames où la hitbox inflige des dégâts.
 * recovery : frames de retour à l'idle (vulnérable).
 */
export type MoveTiming = {
  readonly startup: number;
  readonly active: number;
  readonly recovery: number;
};

/** Timings par défaut, utilisés par tous les coups tant qu'ils ne sont pas spécialisés. */
export const DEFAULT_MOVE_TIMING: MoveTiming = {
  startup: 6,
  active: 3,
  recovery: 10,
};

/** Timings par défaut d'un coup lourd. */
export const HEAVY_MOVE_TIMING: MoveTiming = {
  startup: 10,
  active: 4,
  recovery: 16,
};

/** Timings par défaut d'un coup léger. */
export const LIGHT_MOVE_TIMING: MoveTiming = {
  startup: 4,
  active: 2,
  recovery: 8,
};

/** Dégâts par défaut des coups. */
export const DAMAGE = {
  light: 6,
  heavy: 12,
  /** Dégâts d'auto-dommagement (rush) subis par l'attaquant. */
  rushSelf: 2,
} as const;

/** Knockback par défaut (px/frame appliqués à la victime). */
export const KNOCKBACK = {
  light: { x: 6, y: -2 },
  heavy: { x: 14, y: -6 },
  /** Multiplicateur appliqué quand la victime bloque. */
  blockedMultiplier: 0.4,
} as const;

/** Durées d'état en frames (60 Hz). */
export const STATE_TIMING = {
  /** Hitstun d'un coup léger. */
  lightHitstun: 12,
  /** Hitstun d'un coup lourd. */
  heavyHitstun: 20,
  /** Blockstun multiplicateur de l'hitstun. */
  blockstunMultiplier: 0.6,
  /** Frames de flash blanc après un coup. */
  hitFlash: 3,
  /** Frames de rush (dash avant). */
  rush: 14,
  /** Frames d'invulnérabilité après un rush. */
  rushInvuln: 6,
  /** Durée de l'état ATTACK tant qu'aucun move n'est défini (placeholder T-012). */
  attackPlaceholder: 20,
  /** Blockstun de base en frames (avant multiplicateur). */
  blockstunBase: 12,
} as const;

/** Transitions et procédural de l'Animator (frames à 60 Hz). */
export const ANIMATION = {
  /** Frames de blend d'une transition vers une attaque. */
  transitionToAttack: 3,
  /** Frames de blend d'un retour vers l'idle. */
  transitionToIdle: 8,
  /** Frames de blend par défaut (play()). */
  defaultBlendFrames: 3,
  /** Amplitude de la respiration procédurale (unités logiques, sur y). */
  breathAmplitude: 0.02,
  /** Fréquence de la respiration procédurale en Hz (période = 1 / hz). */
  breathPeriodHz: 0.4,
} as const;

/** Tailles et positions des zones de détection (px, relatives au hip). */
export const HITBOX = {
  /** Largeur de la hurtbox du corps. */
  bodyWidth: 40,
  /** Hauteur de la hurtbox. */
  bodyHeight: 120,
  /** Rayon de la tête. */
  headRadius: 14,
  /** Portée horizontale d'un coup léger. */
  lightReach: 70,
  /** Portée horizontale d'un coup lourd. */
  heavyReach: 100,
  /** Hauteur verticale de la zone d'attaque. */
  attackHeight: 50,
} as const;

/** Particules (étincelles d'impact, KO). */
export const PARTICLES = {
  /** Nombre d'étincelles par impact. */
  impactCount: 14,
  /** Nombre d'étincelles par KO. */
  koCount: 60,
  /** Vitesse initiale max d'une étincelle px/frame. */
  maxSpeed: 9,
  /** Gravité appliquée aux étincelles px/frame². */
  gravity: 0.3,
  /** Durée de vie de base en frames. */
  life: 30,
  /** Variation de durée de vie en frames (±). */
  lifeVariance: 15,
} as const;

/** Règles du round. */
export const ROUND = {
  /** Durée d'un round en secondes. */
  duration: 99,
  /** Nombre de manches gagnantes pour gagner le match (best of 3). */
  roundsToWin: 2,
  /** Maximum de manches jouées. */
  maxRounds: 3,
  /** Durée de l'écran "KO / Round start" en frames. */
  introFreeze: 90,
} as const;

/** Audio. */
export const AUDIO = {
  /** Volume master 0..1. */
  master: 0.8,
  /** Volume des impacts 0..1. */
  hit: 1,
  /** Volume des coups portés en garde 0..1. */
  block: 0.7,
  /** Volume de la musique 0..1. */
  music: 0.5,
} as const;

/** Rendu. */
export const RENDER = {
  /** Flou de glow néon par défaut (shadowBlur). */
  glowBlur: 24,
  /** Épaisseur des os du stickman. */
  limbWidth: 4,
  /** Échelle du stickman : px écran par unité logique (1 unité ≈ 1 m). */
  stickmanScale: 90,
  /** Taille de police du titre. */
  titleFont: 'bold 72px "Segoe UI", Arial, sans-serif',
  /** Taille de police de l'UI. */
  uiFont: 'bold 28px "Segoe UI", Arial, sans-serif',
} as const;

/** Écran-titre. */
export const UI = {
  titleText: 'Cyberpunk Stickman Fighters',
} as const;
/**
 * Identifiant d'une articulation du squelette du stickman (T-007).
 * Défini ici pour éviter tout import circulaire : Skeleton.ts importe ce type.
 */
export type JointId =
  | 'head' | 'neck' | 'spine' | 'hip'
  | 'shoulderL' | 'shoulderR'
  | 'elbowL' | 'elbowR' | 'handL' | 'handR'
  | 'hipL' | 'hipR' | 'kneeL' | 'kneeR' | 'footL' | 'footR';

/**
 * Squelette du stickman : proportions et pose par défaut (T-007).
 * Unités logiques : y négatif = vers le haut, l'origine (hip) est au centre.
 */
export const SKELETON = {
  /** Ordre canonique des articulations (tuple immuable). */
  jointIds: [
    'head', 'neck', 'spine', 'hip',
    'shoulderL', 'shoulderR',
    'elbowL', 'elbowR', 'handL', 'handR',
    'hipL', 'hipR', 'kneeL', 'kneeR', 'footL', 'footR',
  ] as const,
  /** Rayon de la tête (unités logiques). */
  headRadius: 0.13,
  /** Largeur d'épaules (distance épaule gauche → épaule droite). */
  shoulderWidth: 0.5,
  /** Largeur de bassin (distance hanche gauche → hanche droite). */
  hipWidth: 0.28,
  /** Hauteur totale du debout (pieds → sommet de la tête). */
  totalHeight: 1.8,
  /** Pose par défaut : debout idle, symétrique, bras légèrement écartés, genoux fléchis. */
  defaultPose: {
    head: { x: 0, y: -1.18 },
    neck: { x: 0, y: -0.95 },
    spine: { x: 0, y: -0.5 },
    hip: { x: 0, y: 0 },
    shoulderL: { x: -0.25, y: -0.9 },
    shoulderR: { x: 0.25, y: -0.9 },
    elbowL: { x: -0.3, y: -0.55 },
    elbowR: { x: 0.3, y: -0.55 },
    handL: { x: -0.32, y: -0.15 },
    handR: { x: 0.32, y: -0.15 },
    hipL: { x: -0.14, y: 0 },
    hipR: { x: 0.14, y: 0 },
    kneeL: { x: -0.16, y: 0.25 },
    kneeR: { x: 0.16, y: 0.25 },
    footL: { x: -0.18, y: 0.5 },
    footR: { x: 0.18, y: 0.5 },
  } satisfies Record<JointId, Vec2>,
} as const;
