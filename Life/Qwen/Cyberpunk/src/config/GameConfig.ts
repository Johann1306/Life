/**
 * Configuration centralisée du jeu (T-003).
 * Toutes les constantes "tunables" (physique, combat, timings, rendu) sont
 * définies ici, en lecture seule (`as const`). Aucun autre module ne doit
 * définir de constante magique.
 */
import type { Vec2 } from '../core/Math';
import type { SfxName, BgmName } from '../audio/AudioManager';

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
  /** Frames d'immobilisation (hitstop) sur coup porteur : [min, max] (juice T-026 : plus franc). */
  hitstop: [3, 6] as const,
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
  /** Dégâts d'un coup special (doit rester > heavy : le special est la payoff). */
  special: 14,
  /** Dégâts d'auto-dommagement (rush) subis par l'attaquant. */
  rushSelf: 2,
} as const;

/** Knockback par défaut (px/frame appliqués à la victime). */
export const KNOCKBACK = {
  light: { x: 6, y: -2 },
  heavy: { x: 14, y: -6 },
  /** Knockback d'un coup special. */
  special: { x: 14, y: -6 },
  /** Knockback d'un rush. */
  rush: { x: 8, y: -4 },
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
  /** Durée de l'état ATTACK du FSM d'un combattant (frames), bornée par le move en cours. */
  attackPlaceholder: 20,
  /** Blockstun de base en frames (avant multiplicateur). */
  blockstunBase: 12,
} as const;

/**
 * Décor de l'arène (T-023) : fond de combat en couches parallaxées.
 * Tunables du décor ; les positions verticales se dérivent de `PHYSICS.groundY`
 * et `RESOLUTION` au moment de la construction de l'`Arena`.
 */
export const ARENA = {
  /** Nombre de silhouettes d'immeubles lointains (parallaxe `parallaxFar`). */
  skylineFarCount: 24,
  /** Nombre de silhouettes d'immeubles proches (parallaxe `parallaxMid`). */
  skylineNearCount: 14,
  /** Fraction minimale de la hauteur d'un immeuble (relatif à groundY). */
  skylineMinHFrac: 0.08,
  /** Fraction maximale de la hauteur d'un immeuble (relatif à groundY). */
  skylineMaxHFrac: 0.35,
  /** Fraction minimale de la largeur d'un immeuble (relatif à la résolution). */
  skylineMinWFrac: 0.03,
  /** Fraction maximale de la largeur d'un immeuble (relatif à la résolution). */
  skylineMaxWFrac: 0.08,
  /** Nombre maximal de fenêtres allumées par couche (budget de rendu). */
  skylineWindowBudget: 24,
  /** Taille d'une fenêtre allumée (px). */
  windowSize: 4,
  /** Nombre de panneaux holographiques flottants au-dessus de l'horizon. */
  panelCount: 5,
  /** Alpha de base d'un panneau holographique (avant modulation de clignotement). */
  panelAlpha: 0.12,
  /** Nombre de gouttes de pluie de néon (pool pré-alloué). */
  rainCount: 80,
  /** Vitesse de base de la pluie px/s. */
  rainSpeed: 900,
  /** Longueur d'une goutte de pluie px. */
  rainLen: 14,
  /** Alpha de base des bandes de reflet du sol. */
  floorStripeAlpha: 0.08,
  /** Taille de la table de clignotement pré-calculée. */
  flickerTableSize: 64,
  /** Fréquence de clignotement en Hz (index de la table). */
  flickerHz: 8,
  /** Luminosité minimale du clignotement (0..1). */
  flickerMin: 0.6,
  /** Vitesse de défilement du décor de fond px/s. */
  scrollSpeed: 12,
  /** Facteur de parallaxe du skyline lointain. */
  parallaxFar: 0.15,
  /** Facteur de parallaxe des panneaux holographiques. */
  parallaxMid: 0.3,
  /** Facteur de parallaxe de la pluie / du sol. */
  parallaxNear: 0.5,
  /** Graine du PRNG déterministe (silhouettes, fenêtres, panneaux, pluie, clignotement). */
  seed: 2023,
} as const;

/** Réglages du système de combo (T-015), en frames à 60 Hz. */
export const COMBO = {
  /** Frames de recovery annulables : le cancel est possible pendant les frames actives + ce nombre de frames de recovery. */
  cancelRecoveryFrames: 6,
  /** Frames sans impact avant que le compteur de combo ne retombe à 0. */
  comboTimeout: 90,
  /** Hitstun infligé par la variante B du finisher 3 (pas de launcher, victime au sol). */
  groundHitstun: 8,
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
  /** Overshoot de la pose strike au-delà de la cible (V2.2, 0.15 = +15 %). */
  overshootAmount: 0.15,
  /** Frames d'overshoot ressort autour de l'impact (V2.2). */
  overshootFrames: 4,
  /** Nombre de frames de traînée conservées par membre rapide (V2.2). */
  trailFrames: 3,
  /** Vitesse (px écran / frame) au-delà de laquelle un membre laisse une traînée. */
  trailSpeedPx: 2.5,
  /** Nombre de copies fantômes du squelette pendant dash/finisher (V2.2). */
  ghostCount: 3,
  /** Vitesse horizontale (px écran / frame) au-delà de laquelle le combattant
   *  laisse des fantômes (dash/rush ou mouvement rapide marqué). En dessous,
   *  aucun fantôme n'est enregistré ni dessiné (pas de double contour). */
  ghostSpeedPx: 6,
  /** Alpha de la copie fantôme la plus proche du combattant (V2.2). */
  ghostAlphaNear: 0.45,
  /** Alpha de la copie fantôme la plus éloignée (V2.2). */
  ghostAlphaFar: 0.08,
  /** Durée (secondes) d'un cycle de marche complet (4 poses). */
  walkCycleSec: 0.72,
  /** Durée (secondes) d'une garde montante/descendante en idle. */
  idleGuardSec: 1.6,
  /** Durée (secondes) d'un clip de saut / atterrissage. */
  jumpClipSec: 0.36,
  /** Durée (secondes) d'un clip d'hitstun. */
  hitstunClipSec: 0.3,
  /** Durée (secondes) d'un clip de knockdown (rotation complète). */
  knockdownClipSec: 0.5,
  /** Durée (secondes) d'un clip de KO (chute + rebond). */
  koClipSec: 0.9,
} as const;

/**
 * Clé d'attaque fine (V2.2) : un clip par move, avec silhouette propre.
 * Les 10 moves du plan V2.2/V2.3 (3 poings, 3 pieds, dash, saut, spécial, rush).
 */
export type AttackMoveKey =
  | 'jab' | 'cross' | 'uppercut'
  | 'sweep' | 'highKick' | 'roundhouse'
  | 'dashAttack' | 'jumpAttack'
  | 'projectile' | 'rushSuper';

/** Nom de clip d'animation par {@link AttackMoveKey}. */
export const ATTACK_MOVE_CLIP_NAMES: Readonly<Record<AttackMoveKey, string>> = {
  jab: 'attack_jab',
  cross: 'attack_cross',
  uppercut: 'attack_uppercut',
  sweep: 'attack_sweep',
  highKick: 'attack_high_kick',
  roundhouse: 'attack_roundhouse',
  dashAttack: 'attack_dash',
  jumpAttack: 'attack_jump',
  projectile: 'attack_projectile',
  rushSuper: 'attack_rush_super',
};

/**
 * Frame data d'animation par move (V2.2) : frames de windup (anticipation),
 * strike (actif, snap) et recovery (retour amorti) à 60 Hz. Sert de timing aux
 * clips de {@link ATTACK_MOVE_CLIP_NAMES} ; la frame data de combat effective
 * arrive en V2.3 (table PLAN_V2).
 */
export const MOVE_CLIP_FRAMES: Readonly<Record<AttackMoveKey, {
  readonly windup: number;
  readonly strike: number;
  readonly recovery: number;
}>> = {
  jab: { windup: 3, strike: 3, recovery: 6 },
  cross: { windup: 4, strike: 4, recovery: 9 },
  uppercut: { windup: 6, strike: 5, recovery: 16 },
  sweep: { windup: 5, strike: 4, recovery: 10 },
  highKick: { windup: 6, strike: 5, recovery: 12 },
  roundhouse: { windup: 8, strike: 6, recovery: 18 },
  dashAttack: { windup: 4, strike: 6, recovery: 14 },
  jumpAttack: { windup: 3, strike: 6, recovery: 8 },
  projectile: { windup: 12, strike: 2, recovery: 20 },
  rushSuper: { windup: 8, strike: 10, recovery: 24 },
};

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
  /** Hauteur verticale de la zone d'attaque (bande basse, jambes ; haut de la bande haute). */
  attackHeight: 50,
  /** Extension au-dessus du corps de la bande d'attaque haute (doit couvrir la tête : >= 2*headRadius). */
  highBandHeadroom: 28,
} as const;

/** Particules (étincelles d'impact, KO). */
export const PARTICLES = {
  /** Nombre d'étincelles par impact. */
  impactCount: 20,
  /** Nombre d'étincelles par KO. */
  koCount: 72,
  /** Vitesse initiale max d'une étincelle px/frame. */
  maxSpeed: 9,
  /** Gravité appliquée aux étincelles px/frame². */
  gravity: 0.3,
  /** Durée de vie de base en frames. */
  life: 30,
  /** Variation de durée de vie en frames (±). */
  lifeVariance: 15,
  /** Nombre maximal de particules vivantes simultanées (pool pré-alloué). */
  max: 500,
  /** Frames entre deux particules de type trail (mouvement) émises. */
  trailSpawnEvery: 2,
  /** Durée de vie d'une particule trail en frames. */
  trailLife: 12,
  /** Croissance du rayon d'un ring par frame px/frame. */
  ringExpand: 6,
  /** Épaisseur du trait d'un ring px. */
  ringWidth: 3,
  /** Durée de vie d'un ring en frames. */
  ringLife: 18,
  /** Vitesse de remontée d'un texte de combo px/frame. */
  textRise: 1.2,
  /** Durée de vie d'un texte de combo en frames. */
  textLife: 40,
  /** Nombre de particules dust par atterrissage. */
  dustCount: 8,
  /** Vitesse horizontale max d'une particule dust px/frame. */
  dustSpread: 3,
  /** Durée de vie d'une particule dust en frames. */
  dustLife: 20,
  /** Multiplicateur de vélocité par frame (freinement de l'air sur les particules). */
  drag: 0.92,
} as const;

/** Retours d'impact écran (T-017) : screen shake caméra + flash overlay. */
export const SCREEN_FX = {
  /** Amplitude minimale du shake sur coup lourd px. */
  shakeMinPx: 4,
  /** Amplitude maximale du shake sur coup lourd px. */
  shakeMaxPx: 8,
  /** Multiplicateur de décroissance de l'amplitude par frame. */
  shakeDecay: 0.85,
  /** En dessous de cette amplitude, le shake est éteint px. */
  shakeKillPx: 0.5,
  /** Frames de flash blanc sur impact lourd. */
  flashHeavyFrames: 3,
  /** Frames de flash rouge sur dégât. */
  flashDamageFrames: 2,
  /** Multiplicateur de décroissance de l'alpha du flash par frame. */
  flashDecay: 0.8,
  /** En dessous de cet alpha, le flash est éteint. */
  flashKillAlpha: 0.02,
  /** Alpha maximal de l'overlay de flash (0..1). */
  flashMaxAlpha: 0.6,
  /** Dégâts à partir desquels un coup compte comme « lourd ». */
  heavyDamageThreshold: DAMAGE.heavy,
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

/** Spécifique à la scène de combat (FightScene). */
export const FIGHT_SCENE = {
  /** Facteur de lerp du décalage de caméra vers le milieu des combattants par frame. */
  camLerp: 0.1,
  /** Décalage horizontal maximal du fond (parallaxe), px. */
  camMaxOffset: 120,
  /** Distance de chaque combattant au centre de l'arène au départ, px. */
  startOffsetPx: 160,
  /** Frames de pause après la fin du match avant le retour au menu. */
  matchEndDelayFrames: 120,
} as const;

/** Niveau de difficulté de l'IA (mode solo). */
export type Difficulty = 'easy' | 'normal' | 'hard';

/**
 * Profil de l'IA : toutes les probabilités sont dans [0, 1] et sont tirées
 * une fois par frame (RNG seedé, cf. `createSeededRng`).
 */
export type AiProfile = {
  /** Frames d'attente après un changement d'état de l'adversaire (jitter 0..reactionFrames/2). */
  readonly reactionFrames: number;
  /** Probabilité d'attaquer quand on est à portée et actionable. */
  readonly attackChance: number;
  /** Probabilité de chainer un coup supplémentaire pendant la fenêtre de cancel. */
  readonly comboChance: number;
  /** Probabilité de bloquer face à une attaque adverse à portée. */
  readonly blockChance: number;
  /** Probabilité de reculer (trop près, ou esquive face à une attaque). */
  readonly retreatChance: number;
  /** Probabilité de sauter (rare). */
  readonly jumpChance: number;
  /** Probabilité de rush-in quand on est loin. */
  readonly rushChance: number;
  /** Probabilité d'utiliser une spéciale à portée. */
  readonly specialChance: number;
  /** Distance (px) en dessous de laquelle l'IA recule. Doit rester >= PHYSICS.pushOutDistance. */
  readonly minSpacingPx: number;
  /** Distance (px) au-dessus de laquelle l'IA approche. */
  readonly maxSpacingPx: number;
  /** Frames pendant lesquels un comportement engagé (bloc, recul) est tenu. */
  readonly holdFrames: number;
  /** Graine du RNG par défaut du profil. */
  readonly seed: number;
};

/** Profils de difficulté de l'IA (tunables centralisés, T-024). */
export const AI_PROFILES: Readonly<Record<Difficulty, AiProfile>> = {
  easy: {
    reactionFrames: 24,
    attackChance: 0.35,
    comboChance: 0.1,
    blockChance: 0.1,
    retreatChance: 0.4,
    jumpChance: 0.01,
    rushChance: 0.01,
    specialChance: 0.01,
    minSpacingPx: 90,
    maxSpacingPx: 260,
    holdFrames: 30,
    seed: 1337,
  },
  normal: {
    reactionFrames: 10,
    attackChance: 0.8,
    comboChance: 0.4,
    blockChance: 0.4,
    retreatChance: 0.25,
    jumpChance: 0.01,
    rushChance: 0.02,
    specialChance: 0.03,
    minSpacingPx: 70,
    maxSpacingPx: 170,
    holdFrames: 20,
    seed: 4242,
  },
  hard: {
    reactionFrames: 4,
    attackChance: 0.95,
    comboChance: 0.8,
    blockChance: 0.75,
    retreatChance: 0.15,
    jumpChance: 0.02,
    rushChance: 0.05,
    specialChance: 0.08,
    minSpacingPx: 65,
    maxSpacingPx: 130,
    holdFrames: 12,
    seed: 9001,
  },
};

/** Constantes structurelles de l'IA (indépendantes de la difficulté). */
export const AI = {
  /** Difficulté utilisée en mode solo tant que les options n'exposent pas le choix. */
  defaultDifficulty: 'normal' as Difficulty,
  /** Nombre maximal de pressions de coup chainées par plan d'attaque. */
  maxComboLinks: 3,
  /** Frames de relâchement entre deux pressions d'un combo. */
  releaseGapFrames: 6,
  /** Marge (px) depuis un mur au-delà de laquelle l'IA se sent coincée et attaque. */
  cornerMarginPx: 80,
  /** Part des gardes basses de l'IA (1 - cette valeur = part des gardes hautes). */
  lowGuardChance: 0.2,
  /** Probabilité de répondre à un adversaire accroupi par un coup bas. */
  crouchLowBias: 0.7,
};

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
  /** Volume du bus des effets sonores 0..1 (effectif = master × sfx). */
  sfx: 1,
  /** Volume du bus de la musique 0..1 (effectif = master × bgm). */
  bgm: 0.5,
  /** Fréquence d'échantillonnage (Hz) des buffers PCM générés par synthèse procédurale. */
  sampleRate: 44100,
  /** Taille du pool de sources par SFX (rejeu rapide, round-robin). */
  sfxPoolSize: 4,
  /** Fondu (s) appliqué à l'ancienne voix quand un slot du pool est réutilisé. */
  sfxFadeSeconds: 0.005,
  /** Fondu (s) appliqué au BGM lors d'un changement de thème ou d'un arrêt. */
  bgmFadeSeconds: 0.25,
} as const;

/** Noms des effets sonores jouables via `AudioManager.playSfx` (T-019). */
export const SFX_NAMES = [
  'punch_light', 'punch_heavy', 'kick_light', 'kick_heavy', 'block',
  'special_cast', 'special_hit', 'ko', 'jump', 'land', 'dash',
  'combo_tick', 'menu_move', 'menu_select',
] as const;

/** Noms des musiques jouables via `AudioManager.playBgm` (T-019). */
export const BGM_NAMES = ['fight_theme', 'menu_theme'] as const;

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

/** Constantes du glow néon (T-018, helpers `NeonGlow.ts`). */
export const NEON = {
  /** Multiplicateur d'épaisseur du halo par rapport au core (lignes/cercles). */
  haloWidthMultiplier: 1.6,
  /** Flou du halo de texte par défaut (shadowBlur). */
  textBlur: 12,
} as const;

/** Réglages du HUD de combat (T-020) : barres de vie, timer, pips, combo, messages. */
export const HUD = {
  /** Largeur d'une barre de vie px. */
  barWidth: 480,
  /** Hauteur d'une barre de vie px. */
  barHeight: 28,
  /** Marge extérieure des barres (bord canvas → barre) px. */
  barMargin: 40,
  /** Ordonnée du bord haut des barres px. */
  barTop: 36,
  /** Frames d'attente avant que la traîne de dégâts (ghost) ne se referme. */
  ghostDelayFrames: 20,
  /** Vitesse de refermeture de la traîne de dégâts px de vie par seconde. */
  ghostDrainPerSecond: 80,
  /** Frames de flash blanc de la barre après un dégât. */
  flashFrames: 6,
  /** Frames de scale pop (easeOutBack) à l'incrémentation du compteur de combo. */
  comboPopFrames: 8,
  /** Frames de fondu du compteur de combo après son retour à 0. */
  comboFadeFrames: 14,
  /** Décalage vertical du texte de combo sous sa barre px. */
  comboOffsetY: 44,
  /** Police du timer central. */
  timerFont: 'bold 52px "Segoe UI", Arial, sans-serif',
  /** En dessous (ou égal) de cette valeur de secondes, le timer passe en rouge. */
  timerLowSeconds: 10,
  /** Rayon (demi-diagonale) d'un pip de manche px. */
  pipRadius: 7,
  /** Écart entre deux pips px. */
  pipGap: 10,
  /** Durée du message FIGHT! en frames. */
  fightFrames: 75,
  /** Durée du message K.O. en frames. */
  koFrames: 120,
  /** Durée du message PERFECT en frames. */
  perfectFrames: 100,
  /** Fraction de la durée totale occupée par l'entrée (scale pop) du message. */
  msgPopFraction: 0.2,
  /** Fraction de la durée totale occupée par la sortie (fondu) du message. */
  msgFadeFraction: 0.25,
  /** Ordonnée du message central, fraction de RESOLUTION.height. */
  msgY: 0.4,
} as const;

/** Réglages du menu principal (T-021) : titre animé + liste d'options. */
export const MENU = {
  /** Fréquence de pulsation du glow du titre (Hz). */
  titlePulseHz: 0.6,
  /** Amplitude verticale du flottement du titre px. */
  titleBobPx: 6,
  /** Fréquence du flottement vertical du titre (Hz). */
  titleBobHz: 0.3,
  /** Ordonnée de la première option, fraction de RESOLUTION.height. */
  optionsTop: 0.55,
  /** Écart vertical entre deux options px. */
  optionsGap: 64,
  /** Multiplicateur de taille de la police de l'option sélectionnée. */
  selectedScale: 1.25,
  /** Opacité (alpha) des options non sélectionnées (0..1). */
  idleAlpha: 0.6,
  /** Police d'une option du menu. */
  optionFont: 'bold 32px "Segoe UI", Arial, sans-serif',
  /** Flou de glow maximal du titre (shadowBlur). */
  glowBlurMax: 30,
  /** Fréquence de pulsation du glow des options (Hz). */
  glowPulseHz: 1.2,
} as const;

/** Réglages de l'écran de résultat (T-025) : titre néon, score, boutons. */
export const RESULT_SCENE = {
  /** Fréquence de pulsation du glow du titre (Hz). */
  neonPulseHz: 1.2,
  /** Alpha minimal du glow pulsé (0..1). */
  neonPulseMin: 0.55,
  /** Amplitude verticale du flottement du titre px. */
  floatAmplitudePx: 6,
  /** Fréquence du flottement vertical du titre (Hz). */
  floatPeriodHz: 0.5,
  /** Écart vertical entre les deux boutons px. */
  buttonSpacingPx: 90,
  /** Largeur d'un bouton px. */
  buttonWidthPx: 420,
  /** Hauteur d'un bouton px. */
  buttonHeightPx: 72,
  /** Ordonnée du centre du titre px. */
  titleY: 260,
  /** Ordonnée du centre du premier bouton px. */
  buttonsY: 420,
  /** Ordonnée du score px. */
  scoreY: 340,
  /** Musique jouée à l'entrée (clé de `BGM_NAMES`). */
  bgm: 'menu_theme' satisfies BgmName,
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
 * Cibles de proportions du stickman, exprimées en px écran (V2.1) : tête
 * (diamètre) 14, torse 52, bras 2×26, jambes 2×34. `SKELETON.defaultPose`
 * est dérivé de ces valeurs (px → unités logiques via {@link SKELETON.px}).
 */
const SKEL_PX = {
  /** Rayon de la tête px (diamètre 14). */
  headRadius: 7,
  /** Longueur du segment court cou → centre de la tête px. */
  neck: 8,
  /** Longueur du torse (cou → bassin) px. */
  torso: 52,
  /** Longueur du bras (épaule → coude) px. */
  upperArm: 26,
  /** Longueur de l'avant-bras (coude → main) px. */
  foreArm: 26,
  /** Longueur de la cuisse (hanche → genou) px. */
  thigh: 34,
  /** Longueur du tibia (genou → pied) px. */
  shin: 34,
  /** Largeur d'épaules px. */
  shoulderWidth: 26,
  /** Largeur de bassin px. */
  hipWidth: 18,
  /** Distance verticale hanches → pieds dans la pose par défaut px. */
  footDrop: 68,
} as const;

/**
 * Squelette du stickman : proportions et pose par défaut (T-007, V2.1).
 * Unités logiques : y négatif = vers le haut, l'origine (hip) est au centre.
 * Conversions : 1 unité logique = {@link SKELETON.px} × px écran, soit
 * `valeurLogique * RENDER.stickmanScale` px à l'écran.
 */
export const SKELETON = {
  /** Ordre canonique des articulations (tuple immuable). */
  jointIds: [
    'head', 'neck', 'spine', 'hip',
    'shoulderL', 'shoulderR',
    'elbowL', 'elbowR', 'handL', 'handR',
    'hipL', 'hipR', 'kneeL', 'kneeR', 'footL', 'footR',
  ] as const,
  /** Facteur px écran → unités logiques (px × px = unités logiques). */
  px: 1 / RENDER.stickmanScale,
  /** Rayon de la tête (unités logiques ; 14 px de diamètre à l'écran). */
  headRadius: SKEL_PX.headRadius / RENDER.stickmanScale,
  /** Largeur d'épaules (distance épaule gauche → épaule droite, logique). */
  shoulderWidth: SKEL_PX.shoulderWidth / RENDER.stickmanScale,
  /** Largeur de bassin (distance hanche gauche → hanche droite, logique). */
  hipWidth: SKEL_PX.hipWidth / RENDER.stickmanScale,
  /** Longueur du cou (centre de la tête → cou, logique). */
  neckLength: SKEL_PX.neck / RENDER.stickmanScale,
  /** Longueur du torse (cou → bassin, logique). */
  torsoLength: SKEL_PX.torso / RENDER.stickmanScale,
  /** Longueur du bras (épaule → coude, logique). */
  upperArmLength: SKEL_PX.upperArm / RENDER.stickmanScale,
  /** Longueur de l'avant-bras (coude → main, logique). */
  foreArmLength: SKEL_PX.foreArm / RENDER.stickmanScale,
  /** Longueur de la cuisse (hanche → genou, logique). */
  thighLength: SKEL_PX.thigh / RENDER.stickmanScale,
  /** Longueur du tibia (genou → pied, logique). */
  shinLength: SKEL_PX.shin / RENDER.stickmanScale,
  /** Distance verticale hanches → pieds dans la pose par défaut (px écran). */
  footDropPx: SKEL_PX.footDrop,
  /** Hauteur totale du debout (pieds → sommet de la tête, logique). */
  totalHeight: (SKEL_PX.footDrop + SKEL_PX.torso + SKEL_PX.neck + SKEL_PX.headRadius) / RENDER.stickmanScale,
  /**
   * Pose par défaut : debout, symétrique, jambes quasi tendues (cuisse 34 +
   * tibia 34 px), bras pendants (26 + 26 px), tête reliée au cou par un
   * segment court (8 px). Repère hip = {0, 0}, y positif vers le bas.
   */
  defaultPose: {
    head: { x: 0, y: -(SKEL_PX.torso + SKEL_PX.neck) / RENDER.stickmanScale },
    neck: { x: 0, y: -SKEL_PX.torso / RENDER.stickmanScale },
    spine: { x: 0, y: -(SKEL_PX.torso / 2) / RENDER.stickmanScale },
    hip: { x: 0, y: 0 },
    shoulderL: { x: -SKEL_PX.shoulderWidth / 2 / RENDER.stickmanScale, y: -SKEL_PX.torso / RENDER.stickmanScale },
    shoulderR: { x: SKEL_PX.shoulderWidth / 2 / RENDER.stickmanScale, y: -SKEL_PX.torso / RENDER.stickmanScale },
    elbowL: { x: -15 / RENDER.stickmanScale, y: -SKEL_PX.torso / RENDER.stickmanScale + SKEL_PX.upperArm / RENDER.stickmanScale },
    elbowR: { x: 15 / RENDER.stickmanScale, y: -SKEL_PX.torso / RENDER.stickmanScale + SKEL_PX.upperArm / RENDER.stickmanScale },
    handL: { x: -16 / RENDER.stickmanScale, y: 0 },
    handR: { x: 16 / RENDER.stickmanScale, y: 0 },
    hipL: { x: -SKEL_PX.hipWidth / 2 / RENDER.stickmanScale, y: 0 },
    hipR: { x: SKEL_PX.hipWidth / 2 / RENDER.stickmanScale, y: 0 },
    kneeL: { x: -10 / RENDER.stickmanScale, y: SKEL_PX.thigh / RENDER.stickmanScale },
    kneeR: { x: 10 / RENDER.stickmanScale, y: SKEL_PX.thigh / RENDER.stickmanScale },
    footL: { x: -11 / RENDER.stickmanScale, y: SKEL_PX.footDrop / RENDER.stickmanScale },
    footR: { x: 11 / RENDER.stickmanScale, y: SKEL_PX.footDrop / RENDER.stickmanScale },
  } satisfies Record<JointId, Vec2>,
} as const;

/**
 * Famille d'un coup (T-012) : détermine timings, dégâts, knockback, hitstun,
 * portée et SFX. Les 18 moves sont composés à partir de ces données.
 */
export type MoveFamily = 'light' | 'heavy' | 'special' | 'rush';

/** Clé de clip d'animation d'un coup. */
export type MoveClipKey = 'punchHigh' | 'punchLow' | 'kickHigh' | 'kickLow' | 'special' | 'rush';

/** Nom de clip par clé (référencé par `Move.animation`). */
export const MOVE_CLIP_NAMES: Record<MoveClipKey, string> = {
  punchHigh: 'attack_punch_high',
  punchLow: 'attack_punch_low',
  kickHigh: 'attack_kick_high',
  kickLow: 'attack_kick_low',
  special: 'attack_special',
  rush: 'attack_rush',
} as const satisfies Record<MoveClipKey, string>;

/** Dégâts par famille. */
export const MOVE_DAMAGE: Record<MoveFamily, number> = {
  light: DAMAGE.light,
  heavy: DAMAGE.heavy,
  special: DAMAGE.special,
  rush: DAMAGE.heavy,
};

/** Knockback (px/frame) par famille. */
export const MOVE_KNOCKBACK: Record<MoveFamily, { readonly x: number; readonly y: number }> = {
  light: KNOCKBACK.light,
  heavy: KNOCKBACK.heavy,
  special: KNOCKBACK.special,
  rush: KNOCKBACK.rush,
};

/** Hitstun (frames) par famille. */
export const MOVE_HITSTUN: Record<MoveFamily, number> = {
  light: STATE_TIMING.lightHitstun,
  heavy: STATE_TIMING.heavyHitstun,
  special: STATE_TIMING.heavyHitstun,
  rush: STATE_TIMING.rush,
};

/** Hitstop (frames) par famille, borné par `TIMING.hitstop` [min, max]. */
export const MOVE_HITSTOP: Record<MoveFamily, number> = {
  light: TIMING.hitstop[0],
  heavy: TIMING.hitstop[1],
  special: TIMING.hitstop[1],
  rush: TIMING.hitstop[0],
};

/** Portée horizontale (px) par famille. */
export const MOVE_REACH: Record<MoveFamily, number> = {
  light: HITBOX.lightReach,
  heavy: HITBOX.heavyReach,
  special: HITBOX.heavyReach,
  rush: HITBOX.lightReach,
};

/** Clé SFX d'impact par famille (typée {@link SfxName} : une clé inconnue casse la compilation). */
export const MOVE_SFX: Record<MoveFamily, SfxName> = {
  light: 'punch_light',
  heavy: 'punch_heavy',
  special: 'special_cast',
  rush: 'dash',
};

/** Description d'une famille de coups : données composées des constantes ci-dessus. */
export type MoveFamilyDef = {
  readonly timing: MoveTiming;
  readonly damage: number;
  readonly knockback: { readonly x: number; readonly y: number };
  readonly hitstun: number;
  readonly hitstop: number;
  readonly reach: number;
  /** Clé SFX de la famille (typée, cf. {@link MOVE_SFX}). */
  readonly sfx: SfxName;
  /** Dégâts auto-infligés à l'attaquant (rush). */
  readonly selfDamage: number;
  /** Frames d'invulnérabilité de l'attaquant après le coup. */
  readonly invulnFrames: number;
};

/**
 * Définition par famille des 18 moves (T-012).
 * Timings : léger 4/2/8, lourd 10/4/16, special & rush 6/3/10.
 */
export const MOVE_DEFS: Record<MoveFamily, MoveFamilyDef> = {
  light: {
    timing: LIGHT_MOVE_TIMING,
    damage: MOVE_DAMAGE.light,
    knockback: MOVE_KNOCKBACK.light,
    hitstun: MOVE_HITSTUN.light,
    hitstop: MOVE_HITSTOP.light,
    reach: MOVE_REACH.light,
    sfx: MOVE_SFX.light,
    selfDamage: 0,
    invulnFrames: 0,
  },
  heavy: {
    timing: HEAVY_MOVE_TIMING,
    damage: MOVE_DAMAGE.heavy,
    knockback: MOVE_KNOCKBACK.heavy,
    hitstun: MOVE_HITSTUN.heavy,
    hitstop: MOVE_HITSTOP.heavy,
    reach: MOVE_REACH.heavy,
    sfx: MOVE_SFX.heavy,
    selfDamage: 0,
    invulnFrames: 0,
  },
  special: {
    timing: DEFAULT_MOVE_TIMING,
    damage: MOVE_DAMAGE.special,
    knockback: MOVE_KNOCKBACK.special,
    hitstun: MOVE_HITSTUN.special,
    hitstop: MOVE_HITSTOP.special,
    reach: MOVE_REACH.special,
    sfx: MOVE_SFX.special,
    selfDamage: 0,
    invulnFrames: 0,
  },
  rush: {
    timing: DEFAULT_MOVE_TIMING,
    damage: MOVE_DAMAGE.rush,
    knockback: MOVE_KNOCKBACK.rush,
    hitstun: MOVE_HITSTUN.rush,
    hitstop: MOVE_HITSTOP.rush,
    reach: MOVE_REACH.rush,
    sfx: MOVE_SFX.rush,
    selfDamage: DAMAGE.rushSelf,
    invulnFrames: STATE_TIMING.rushInvuln,
  },
};
