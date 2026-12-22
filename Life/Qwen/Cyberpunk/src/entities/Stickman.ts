/**
 * Rendu du stickman combattant (T-011) : fait refléter par un {@link Animator}
 * l'état logique d'un {@link Fighter} (9 états), puis dessine le squelette
 * néon (glow additif + trait plein) ancré sur les pieds du combattant.
 *
 * Contrat « zéro allocation par frame » :
 * - la table `Record<FighterState, Clip>` des 9 clips et la table de durées
 *   sont construites **une fois au chargement du module** (constantes gelées) ;
 * - l'`Animator`, le {@link SkeletonStyle} et l'origine sont alloués une seule
 *   fois au constructeur ;
 * - {@link Stickman.update} n'appelle `Animator.play` que lorsque l'état
 *   logique change (ou que la garde passe true → false) ;
 * - {@link Stickman.render} ne crée aucun objet : il mutate l'origine, applique
 *   le miroir via les transformations du contexte et délègue à `drawSkeleton`.
 *
 * Repère : `fighter.x` est l'abscisse au sol, `fighter.y` l'ordonnée des
 * pieds. Le hip du squelette est placé à `fighter.y - 0.5 * scale` (les pieds
 * du squelette sont à `+0.5` unité logique sous le hip). Un combattant qui
 * regarde à gauche (`facing === -1`) est miroité horizontalement autour de
 * `fighter.x` : le côté « avant » des poses est toujours vers l'adversaire.
 *
 * Note : `BLOCKSTUN` n'est jamais atteint par le Fighter (T-010) ; la pose de
 * garde est donc déclenchée par `fighter.blocking`.
 */
import type { FighterState } from './Fighter';
import { Fighter } from './Fighter';
import { RENDER, SKELETON } from '../config/GameConfig';
import type { FighterPalette } from '../config/Colors';
import type { Vec2 } from '../core/Math';
import type { SkeletonStyle } from '../animation/Skeleton';
import { drawSkeleton } from '../animation/Skeleton';
import type { Clip } from '../animation/Clip';
import { Animator } from '../animation/Animator';
import type { Pose } from '../animation/Pose';
import { armRaisedPose, clonePose, idlePose } from '../animation/Pose';

/**
 * Fabrique un clip mono-pose : keyframe unique à t = 0 et t = 1 (même pose),
 * donc échantillonné de façon constante quelle que soit l'horloge.
 * @param pose Pose cible (clonée).
 */
function staticClip(pose: Pose): Clip {
  const kf = { time: 0, pose, easing: (t: number) => t };
  return Object.freeze({
    keyframes: Object.freeze([kf, { time: 1, pose, easing: (t: number) => t }]),
  });
}

/**
 * Convertit un point exprimé en px écran (repère hip, y vers le bas) en
 * unités logiques, pour alimenter les poses de base.
 * @param x Abscisse px.
 * @param y Ordonnée px.
 * @returns Point en unités logiques.
 */
function at(x: number, y: number): Vec2 {
  return { x: x * SKELETON.px, y: y * SKELETON.px };
}

/**
 * Clone d'une pose avec translation uniforme `(dx, dy)` en px écran.
 * @param base Pose source (jamais mutée).
 * @param dxPx Translation horizontale px.
 * @param dyPx Translation verticale px.
 */
function translated(base: Pose, dxPx: number, dyPx: number): Pose {
  const p = clonePose(base);
  const dx = dxPx * SKELETON.px;
  const dy = dyPx * SKELETON.px;
  for (const id of SKELETON.jointIds) {
    const j = p[id];
    j.x += dx;
    j.y += dy;
  }
  return p;
}

/**
 * Poses de base des états non-idle, construites une fois au chargement.
 * Convention : « avant » du combattant = +x (le miroir gère le facing) ;
 * coordonnées en px écran (repère hip, y vers le bas), converties via `at`.
 * Proportions V2.1 : torse 52, bras 2×26, jambes 2×34, pieds à +68.
 */
const BASE_POSES = {
  /** Accroupi : bassin abaissé, genoux très fléchis, pieds ancrés au sol. */
  crouch: (() => {
    const p = idlePose();
    p.head = at(6, -20);
    p.neck = at(4, -12);
    p.spine = at(2, 6);
    p.shoulderL = at(-16, -10);
    p.shoulderR = at(18, -10);
    p.elbowL = at(-22, 12);
    p.elbowR = at(24, 10);
    p.handL = at(-14, 30);
    p.handR = at(20, 28);
    p.hipL = at(-9, 22);
    p.hipR = at(9, 22);
    p.kneeL = at(-30, 44);
    p.kneeR = at(30, 44);
    // Pieds ancrés au sol (y = footDropPx comme l'idle).
    p.footL = at(-14, SKELETON.footDropPx);
    p.footR = at(14, SKELETON.footDropPx);
    return p;
  })(),
  /** Attaque : bras avant tendu vers l'avant, bras arrière en garde. */
  attack: (() => {
    const p = translated(idlePose(), -9, 0);
    p.head = at(10, -58);
    p.neck = at(4, -52);
    p.spine = at(0, -26);
    p.shoulderR = at(16, -52);
    p.elbowR = at(42, -52);
    p.handR = at(68, -52);
    p.elbowL = at(-20, -34);
    p.handL = at(-6, -44);
    p.kneeR = at(26, 34);
    p.footR = at(36, SKELETON.footDropPx);
    return p;
  })(),
  /** Étourdissement : buste en arrière, tête rejetée, bras ballants. */
  hitstun: (() => {
    const p = translated(idlePose(), -14, 5);
    p.head = at(-32, -54);
    p.neck = at(-22, -48);
    p.spine = at(-9, -22);
    p.shoulderL = at(-40, -46);
    p.shoulderR = at(0, -46);
    p.elbowL = at(-50, -20);
    p.elbowR = at(14, -20);
    p.handL = at(-46, 6);
    p.handR = at(22, 6);
    p.kneeL = at(-28, 34);
    p.footL = at(-40, SKELETON.footDropPx);
    p.footR = at(32, SKELETON.footDropPx);
    return p;
  })(),
  /** Garde haute : avant-bras croisés devant le visage. */
  guard: (() => {
    const p = idlePose();
    p.elbowL = at(-18, -30);
    p.elbowR = at(22, -30);
    p.handL = at(14, -56);
    p.handR = at(28, -52);
    p.kneeL = at(-22, 34);
    p.kneeR = at(22, 34);
    return p;
  })(),
  /** Rush : buste penché en avant, jambes tendues en arrière. */
  rush: (() => {
    const p = translated(idlePose(), 14, 0);
    p.head = at(40, -56);
    p.neck = at(32, -48);
    p.spine = at(14, -24);
    p.shoulderL = at(14, -46);
    p.shoulderR = at(46, -46);
    p.elbowL = at(-8, -30);
    p.elbowR = at(64, -38);
    p.handL = at(-26, -14);
    p.handR = at(86, -26);
    p.kneeL = at(-18, 34);
    p.kneeR = at(6, 36);
    p.footL = at(-46, SKELETON.footDropPx);
    p.footR = at(-22, SKELETON.footDropPx);
    return p;
  })(),
  /** KO : effondré sur le dos, tête à l'arrière, corps à hauteur du sol. */
  ko: (() => {
    const p = idlePose();
    p.head = at(-90, 33);
    p.neck = at(-72, 33);
    p.spine = at(-36, 33);
    p.hip = at(0, 33);
    p.shoulderL = at(-63, 18);
    p.shoulderR = at(-63, 48);
    p.elbowL = at(-76, -5);
    p.elbowR = at(-45, 63);
    p.handL = at(-99, -9);
    p.handR = at(-27, 63);
    p.hipL = at(13, 33);
    p.hipR = at(13, 33);
    p.kneeL = at(45, 9);
    p.kneeR = at(45, 45);
    p.footL = at(77, 0);
    p.footR = at(77, 45);
    return p;
  })(),
};

/**
 * Table des 9 clips, construite une seule fois au chargement du module.
 * - IDLE : idle → bras levé → idle (boucle, respiration de l'Animator) ;
 * - WALK : jambe avant/jambe arrière (phase de marche) ;
 * - JUMP : jambes repliées, bras écartés ;
 * - CROUCH / BLOCKSTUN / KO : poses statiques ;
 * - ATTACK : bras avant tendu (pose statique, le Fighter borne la durée) ;
 * - HITSTUN : buste en arrière ; RUSH : buste penché en avant.
 */
const STATE_CLIPS: Record<FighterState, Clip> = Object.freeze({
  IDLE: Object.freeze({
    keyframes: Object.freeze([
      { time: 0, pose: idlePose(), easing: (t: number) => t },
      { time: 0.5, pose: armRaisedPose(), easing: (t: number) => t },
      { time: 1, pose: idlePose(), easing: (t: number) => t },
    ]),
  }),
  WALK: Object.freeze({
    keyframes: Object.freeze([
      { time: 0, pose: translated(idlePose(), 0, 2), easing: (t: number) => t },
      { time: 0.5, pose: (() => {
        const p = idlePose();
        p.kneeL = at(-28, 30);
        p.footL = at(-42, 58);
        p.kneeR = at(6, 32);
        p.footR = at(30, SKELETON.footDropPx);
        return p;
      })(), easing: (t: number) => t },
      { time: 1, pose: translated(idlePose(), 0, 2), easing: (t: number) => t },
    ]),
  }),
  CROUCH: staticClip(BASE_POSES.crouch),
  JUMP: staticClip((() => {
    const p = idlePose();
    p.kneeL = at(-28, 10);
    p.kneeR = at(28, 10);
    p.footL = at(-14, 30);
    p.footR = at(32, 26);
    p.elbowL = at(-40, -52);
    p.elbowR = at(40, -52);
    p.handL = at(-54, -78);
    p.handR = at(54, -78);
    return p;
  })()),
  ATTACK: staticClip(BASE_POSES.attack),
  HITSTUN: staticClip(BASE_POSES.hitstun),
  BLOCKSTUN: staticClip(BASE_POSES.guard),
  RUSH: staticClip(BASE_POSES.rush),
  KO: staticClip(BASE_POSES.ko),
});

/** Durées (secondes) des clips bouclants par état. */
const LOOP_DURATIONS: Record<FighterState, number> = Object.freeze({
  IDLE: 2.4,
  WALK: 0.8,
  CROUCH: 0.5,
  JUMP: 0.5,
  ATTACK: 0.5,
  HITSTUN: 0.5,
  BLOCKSTUN: 0.5,
  RUSH: 0.5,
  KO: 0.5,
});

/** États dont le clip boucle. */
const LOOPING: ReadonlySet<FighterState> = new Set<FighterState>(['IDLE', 'WALK']);

/**
 * États « libres » au sol (IDLE/WALK/CROUCH) : pendant que `fighter.blocking`
 * est vrai, la pose de garde (clip BLOCKSTUN, non bouclant) les remplace.
 */
const FREE_STATES: ReadonlySet<FighterState> = new Set<FighterState>(['IDLE', 'WALK', 'CROUCH']);

/** Stickman lié à un {@link Fighter} : pose et position suivent son état. */
export class Stickman {
  private readonly fighter: Fighter;
  private readonly animator: Animator;
  private readonly style: SkeletonStyle;
  /** État logique vu au dernier `update` (détection de changement). */
  private prevState: FighterState;
  /** Garde active (état libre + `blocking`) au dernier `update` : le clip de
   *  garde n'est (re)joué que sur bascule effective, jamais par frame. */
  private prevGuard = false;

  /**
   * Ordonnée du hip (px écran) pour des pieds à `feetY` : le hip est ancré
   * {@link SKELETON.footDropPx} au-dessus des pieds de la pose par défaut.
   * @param feetY Ordonnée monde des pieds (px).
   * @returns Ordonnée du hip (px).
   */
  private static hipY(feetY: number): number {
    return feetY - SKELETON.footDropPx;
  }

  /**
   * @param fighter Combattant piloté (position, état, facing lus à chaque frame).
   * @param palette Palette du combattant (couleurs du corps et du glow).
   */
  constructor(fighter: Fighter, palette: FighterPalette) {
    this.fighter = fighter;
    this.animator = new Animator();
    this.prevState = fighter.state;
    this.style = {
      core: palette.core,
      glow: palette.glow,
      lineWidth: RENDER.limbWidth,
      scale: RENDER.stickmanScale,
      origin: { x: fighter.x, y: Stickman.hipY(fighter.y) },
      glowBlur: RENDER.glowBlur,
    };
    this.playState(fighter.state, this.fighter.blocking && FREE_STATES.has(fighter.state));
  }

  /**
   * Pas de simulation : rejoue le clip si l'état ou la garde a basculé, puis
   * avance l'Animator. Aucune allocation.
   * @param dt Pas de temps en secondes (`TIMING.fixedDt` attendu).
   */
  update(dt: number): void {
    const state = this.fighter.state;
    // BLOCKSTUN n'est jamais atteint par le Fighter (T-010) : la pose de garde
    // est déclenchée par `fighter.blocking` en état libre.
    const guard = this.fighter.blocking && FREE_STATES.has(state);
    if (state !== this.prevState) {
      this.playState(state, guard);
      this.prevState = state;
    } else if (guard !== this.prevGuard) {
      // Bascule effective de la garde : sur true → clip de garde (non
      // bouclant), sur false → retour au clip de l'état courant.
      this.playState(state, guard);
    }
    this.prevGuard = guard;
    this.animator.update(dt);
  }

  /**
   * Dessine le stickman : ancre l'origine sur les pieds du combattant, miroite
   * si le combattant regarde à gauche, délègue à `drawSkeleton`. Aucune
   * allocation.
   * @param ctx Contexte canvas cible.
   */
  render(ctx: CanvasRenderingContext2D): void {
    const origin: Vec2 = this.style.origin;
    origin.x = this.fighter.x;
    origin.y = Stickman.hipY(this.fighter.y);

    ctx.save();
    if (this.fighter.facing === -1) {
      ctx.translate(2 * origin.x, 0);
      ctx.scale(-1, 1);
    }
    drawSkeleton(ctx, this.animator.currentPose(), this.style);
    ctx.restore();
  }

  /**
   * Joue le clip affiché : pose de garde (BLOCKSTUN, non bouclant) si la
   * garde est active, sinon clip de l'état (loop pour IDLE/WALK).
   * @param state État logique courant du Fighter.
   * @param guard Garde active (état libre + `blocking`).
   */
  private playState(state: FighterState, guard: boolean): void {
    if (guard) {
      this.animator.play(STATE_CLIPS.BLOCKSTUN, LOOP_DURATIONS.BLOCKSTUN, false, 1);
      return;
    }
    const clip = STATE_CLIPS[state];
    const loop = LOOPING.has(state);
    this.animator.play(clip, LOOP_DURATIONS[state], loop, 1);
  }
}
