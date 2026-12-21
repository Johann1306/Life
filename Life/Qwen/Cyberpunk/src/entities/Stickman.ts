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
import { RENDER } from '../config/GameConfig';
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
 * Clone d'une pose avec translation uniforme `(dx, dy)` (unités logiques).
 * @param base Pose source (jamais mutée).
 */
function translated(base: Pose, dx: number, dy: number): Pose {
  const p = clonePose(base);
  for (const id of Object.keys(p) as (keyof Pose)[]) {
    const j = p[id];
    j.x += dx;
    j.y += dy;
  }
  return p;
}

/**
 * Poses de base des états non-idle, construites une fois au chargement.
 * Convention : « avant » du combattant = +x (le miroir gère le facing).
 */
const BASE_POSES = {
  /** Accroupi : tout le haut du corps abaissé, genoux très fléchis. */
  crouch: (() => {
    const p = translated(idlePose(), 0, 0.4);
    p.head = { x: 0.05, y: -0.78 };
    p.neck = { x: 0.05, y: -0.6 };
    p.shoulderL = { x: -0.2, y: -0.55 };
    p.shoulderR = { x: 0.3, y: -0.55 };
    p.elbowL = { x: -0.3, y: -0.25 };
    p.elbowR = { x: 0.35, y: -0.3 };
    p.handL = { x: -0.2, y: -0.05 };
    p.handR = { x: 0.35, y: -0.1 };
    p.kneeL = { x: -0.3, y: 0.15 };
    p.kneeR = { x: 0.35, y: 0.15 };
    // Pieds ancrés au sol (y = 0.5 comme l'idle) : seule la partie haute est
    // abaissée par la translation ci-dessus.
    p.footL = { x: -0.18, y: 0.5 };
    p.footR = { x: 0.18, y: 0.5 };
    return p;
  })(),
  /** Attaque : bras avant tendu vers l'avant, bras arrière en garde. */
  attack: (() => {
    const p = translated(idlePose(), -0.1, 0);
    p.head = { x: 0.1, y: -1.15 };
    p.shoulderR = { x: 0.3, y: -0.9 };
    p.elbowR = { x: 0.55, y: -0.9 };
    p.handR = { x: 0.85, y: -0.9 };
    p.elbowL = { x: -0.25, y: -0.6 };
    p.handL = { x: -0.05, y: -0.75 };
    p.kneeR = { x: 0.3, y: 0.25 };
    p.footR = { x: 0.4, y: 0.5 };
    return p;
  })(),
  /** Étourdissement : buste en arrière, tête rejetée, bras ballants. */
  hitstun: (() => {
    const p = translated(idlePose(), -0.15, 0.05);
    p.head = { x: -0.35, y: -1.05 };
    p.neck = { x: -0.25, y: -0.85 };
    p.spine = { x: -0.1, y: -0.45 };
    p.shoulderL = { x: -0.45, y: -0.8 };
    p.shoulderR = { x: 0.0, y: -0.8 };
    p.elbowL = { x: -0.55, y: -0.45 };
    p.elbowR = { x: 0.15, y: -0.45 };
    p.handL = { x: -0.5, y: -0.1 };
    p.handR = { x: 0.25, y: -0.1 };
    p.kneeL = { x: -0.3, y: 0.25 };
    p.footL = { x: -0.45, y: 0.5 };
    p.footR = { x: 0.35, y: 0.5 };
    return p;
  })(),
  /** Garde haute : avant-bras croisés devant le visage. */
  guard: (() => {
    const p = idlePose();
    p.elbowL = { x: -0.2, y: -0.6 };
    p.elbowR = { x: 0.25, y: -0.6 };
    p.handL = { x: 0.15, y: -0.95 };
    p.handR = { x: 0.3, y: -0.9 };
    p.kneeL = { x: -0.25, y: 0.25 };
    p.kneeR = { x: 0.25, y: 0.25 };
    return p;
  })(),
  /** Rush : buste penché en avant, jambes tendues en arrière. */
  rush: (() => {
    const p = translated(idlePose(), 0.15, 0);
    p.head = { x: 0.45, y: -1.05 };
    p.neck = { x: 0.35, y: -0.85 };
    p.spine = { x: 0.15, y: -0.45 };
    p.shoulderL = { x: 0.15, y: -0.8 };
    p.shoulderR = { x: 0.5, y: -0.8 };
    p.elbowL = { x: -0.1, y: -0.6 };
    p.elbowR = { x: 0.7, y: -0.7 };
    p.handL = { x: -0.3, y: -0.5 };
    p.handR = { x: 0.95, y: -0.6 };
    p.kneeL = { x: -0.2, y: 0.25 };
    p.kneeR = { x: 0.05, y: 0.3 };
    p.footL = { x: -0.5, y: 0.45 };
    p.footR = { x: -0.25, y: 0.5 };
    return p;
  })(),
  /** KO : effondré sur le dos, tête à gauche (vers l'arrière). */
  ko: (() => {
    const p = idlePose();
    p.head = { x: -1.0, y: 0.37 };
    p.neck = { x: -0.8, y: 0.37 };
    p.spine = { x: -0.4, y: 0.37 };
    p.hip = { x: 0, y: 0.37 };
    p.shoulderL = { x: -0.7, y: 0.2 };
    p.shoulderR = { x: -0.7, y: 0.54 };
    p.elbowL = { x: -0.85, y: -0.05 };
    p.elbowR = { x: -0.5, y: 0.7 };
    p.handL = { x: -1.1, y: -0.1 };
    p.handR = { x: -0.3, y: 0.7 };
    p.hipL = { x: 0.14, y: 0.37 };
    p.hipR = { x: 0.14, y: 0.37 };
    p.kneeL = { x: 0.5, y: 0.1 };
    p.kneeR = { x: 0.5, y: 0.5 };
    p.footL = { x: 0.85, y: 0.0 };
    p.footR = { x: 0.85, y: 0.5 };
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
      { time: 0, pose: translated(idlePose(), 0, 0.02), easing: (t: number) => t },
      { time: 0.5, pose: (() => {
        const p = idlePose();
        p.kneeL = { x: -0.3, y: 0.3 };
        p.footL = { x: -0.45, y: 0.4 };
        p.kneeR = { x: 0.05, y: 0.28 };
        p.footR = { x: 0.3, y: 0.5 };
        return p;
      })(), easing: (t: number) => t },
      { time: 1, pose: translated(idlePose(), 0, 0.02), easing: (t: number) => t },
    ]),
  }),
  CROUCH: staticClip(BASE_POSES.crouch),
  JUMP: staticClip((() => {
    const p = idlePose();
    p.kneeL = { x: -0.3, y: 0.1 };
    p.kneeR = { x: 0.3, y: 0.1 };
    p.footL = { x: -0.15, y: 0.3 };
    p.footR = { x: 0.35, y: 0.25 };
    p.elbowL = { x: -0.45, y: -0.8 };
    p.elbowR = { x: 0.45, y: -0.8 };
    p.handL = { x: -0.6, y: -1.05 };
    p.handR = { x: 0.6, y: -1.05 };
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
      origin: { x: fighter.x, y: fighter.y - 0.5 * RENDER.stickmanScale },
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
    origin.y = this.fighter.y - 0.5 * RENDER.stickmanScale;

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
