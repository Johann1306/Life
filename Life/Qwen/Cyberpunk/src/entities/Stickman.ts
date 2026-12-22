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
import { ANIMATION, RENDER, SKELETON } from '../config/GameConfig';
import type { FighterPalette } from '../config/Colors';
import type { Vec2 } from '../core/Math';
import type { SkeletonStyle } from '../animation/Skeleton';
import { drawGhosts, drawSkeleton } from '../animation/Skeleton';
import type { Clip } from '../animation/Clip';
import { Animator } from '../animation/Animator';
import type { Pose } from '../animation/Pose';
import { clonePose, copyPose, idlePose } from '../animation/Pose';
import { LOCOMOTION_CLIPS, MOVE_CLIPS } from '../animation/MoveClips';
import type { AttackMoveKey } from '../config/GameConfig';
import { Trail } from '../effects/Trail';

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
  // V2.2 : idle (garde montante/descendante), marche (4 poses + bob), saut,
  // hitstun et KO viennent de la bibliothèque de clips (MoveClips).
  IDLE: LOCOMOTION_CLIPS.idle.clip,
  WALK: LOCOMOTION_CLIPS.walk.clip,
  CROUCH: staticClip(BASE_POSES.crouch),
  JUMP: LOCOMOTION_CLIPS.jump.clip,
  ATTACK: staticClip(BASE_POSES.attack),
  HITSTUN: LOCOMOTION_CLIPS.hitstun.clip,
  BLOCKSTUN: staticClip(BASE_POSES.guard),
  RUSH: staticClip(BASE_POSES.rush),
  KO: LOCOMOTION_CLIPS.ko.clip,
});

/** Durées (secondes) des clips par état (V2.2 : issues de MoveClips). */
const LOOP_DURATIONS: Record<FighterState, number> = Object.freeze({
  IDLE: LOCOMOTION_CLIPS.idle.durationSec,
  WALK: LOCOMOTION_CLIPS.walk.durationSec,
  CROUCH: 0.5,
  JUMP: LOCOMOTION_CLIPS.jump.durationSec,
  ATTACK: 0.5,
  HITSTUN: LOCOMOTION_CLIPS.hitstun.durationSec,
  BLOCKSTUN: 0.5,
  RUSH: 0.5,
  KO: LOCOMOTION_CLIPS.ko.durationSec,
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
  /** Traînées lumineuses des membres rapides (V2.2). */
  private readonly trail: Trail;
  /** Style de trait des traînées (alloué une fois). */
  private readonly trailStyle: { color: string; lineWidth: number; scale: number; origin: Vec2 };
  /** Historique de poses fantômes, du plus ancien au plus récent (V2.2). */
  private readonly ghosts: Pose[];
  /** Nombre de poses fantômes réellement enregistrées (window = `ghosts.length - ghostCount` entrées, du plus récent au plus ancien). */
  private ghostCount = 0;
  /** Abscisse monde enregistrée avec chaque pose fantôme (décalage du mouvement). */
  private readonly ghostXs: number[];
  /** `ghostXs` exprimé dans l'espace du ctx courant (miroir si facing -1),
   *  pré-alloué : sans quoi le `scale(-1,1)` du miroir refléterait les
   *  fantômes vers l'arrière du corps (x écran = 2·origin.x - x monde). */
  private readonly ghostDrawXs: number[];
  /** `true` tant que le mouvement courant est assez rapide pour des fantômes. */
  private ghostsActive = false;
  /** Abscisse monde du frame précédent (vitesse horizontale des fantômes). */
  private prevX: number;
  /** `true` pendant qu'un clip de move (playMove) tourne. */
  private movePlaying = false;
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
    this.trail = new Trail();
    this.ghosts = Array.from({ length: ANIMATION.ghostCount }, () => idlePose());
    this.ghostXs = Array.from({ length: ANIMATION.ghostCount }, () => fighter.x);
    this.ghostDrawXs = new Array<number>(ANIMATION.ghostCount).fill(0);
    this.prevX = fighter.x;
    this.prevState = fighter.state;
    this.style = {
      core: palette.core,
      glow: palette.glow,
      lineWidth: RENDER.limbWidth,
      scale: RENDER.stickmanScale,
      origin: { x: fighter.x, y: Stickman.hipY(fighter.y) },
      glowBlur: RENDER.glowBlur,
    };
    this.trailStyle = {
      color: palette.glow,
      lineWidth: RENDER.limbWidth,
      scale: RENDER.stickmanScale,
      origin: this.style.origin,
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

    // V2.2 : traînées (membres rapides) + historique fantôme (dash/finisher).
    this.trail.push(this.animator.currentPose());
    // Fantômes uniquement pendant un mouvement rapide marqué (rush/dash ou
    // vitesse horizontale >= ANIMATION.ghostSpeedPx) : en idle/marche/attaque
    // ils seraient quasi superposés au corps et formeraient un double contour.
    const dx = this.fighter.x - this.prevX;
    this.prevX = this.fighter.x;
    const fast = this.fighter.state === 'RUSH' || Math.abs(dx) >= ANIMATION.ghostSpeedPx;
    if (fast && !this.ghostsActive) this.ghostCount = 0; // purge l'ancien dash
    this.ghostsActive = fast;
    if (fast) this.recordGhost();
    if (this.movePlaying && this.animator.finished) {
      this.movePlaying = false;
      this.playState(this.fighter.state, this.fighter.blocking && FREE_STATES.has(this.fighter.state));
    }
  }

  /**
   * Décale l'historique des fantômes d'une frame et y place la pose courante
   * (clone, buffer pré-alloué). Aucune allocation.
   *
   * Invariant : les `ghostCount` dernières entrées de `ghosts`/`ghostXs` sont
   * Invariant : les `ghostCount` PREMIÈRES entrées de `ghosts`/`ghostXs` sont
   * les seules enregistrées, du plus ancien (index 0) au plus récent (dernière
   * entrée enregistrée). Le suffixe [ghostCount, len) reste au contenu initial
   * (idle @ spawn) et n'est JAMAIS lu : le décaler vers la droite le propageait
   * jusqu'aux slots enregistrés (bonhomme idle figé au spawn).
   */
  private recordGhost(): void {
    const len = this.ghosts.length;
    const current = this.animator.currentPose();
    if (this.ghostCount < len) {
      // Slot libre : on remplit de l'index 0 vers la fin (ancien → récent).
      const i = this.ghostCount;
      const dst = this.ghosts[i];
      if (dst !== undefined) copyPose(current, dst);
      this.ghostXs[i] = this.fighter.x;
      this.ghostCount++;
      return;
    }
    // Buffer plein : décale d'un cran vers la gauche (perd l'entrée la plus
    // ancienne), puis écrit la pose courante en fin de buffer (la plus récente).
    const last = this.ghosts[len - 1];
    for (let i = 0; i < len - 1; i++) {
      const src = this.ghosts[i + 1];
      const dst = this.ghosts[i];
      if (src !== undefined && dst !== undefined) copyPose(src, dst);
      this.ghostXs[i] = this.ghostXs[i + 1] ?? this.fighter.x;
    }
    if (last !== undefined) copyPose(current, last);
    this.ghostXs[len - 1] = this.fighter.x;
  }

  /**
   * Joue le clip d'un move (V2.2) : clip non bouclant, blend
   * {@link ANIMATION.transitionToAttack} frames. À la fin du clip, le Stickman
   * revient automatiquement au clip de l'état logique au prochain `update`.
   * @param key Move à jouer (voir {@link MOVE_CLIPS}).
   */
  playMove(key: AttackMoveKey): void {
    const set = MOVE_CLIPS[key];
    if (set === undefined) return;
    this.movePlaying = true;
    this.animator.playBlend(set.clip, set.durationSec, false, 1, ANIMATION.transitionToAttack);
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
    // V2.2 : fantômes (dash/finisher) puis traînées lumineuses, en additif.
    // Dessinés APRÈS le squelette pour ne pas décaler l'ordre des tracés.
    if (this.ghostsActive && this.ghostCount > 1) {
      // Compense le miroir du ctx : un fantôme enregistré au monde `x` doit
      // atterrir à l'écran en `x`, pas reflété de l'autre côté du corps.
      const mirror = this.fighter.facing === -1;
      for (let i = 0; i < this.ghostDrawXs.length; i++) {
        const x = this.ghostXs[i] ?? origin.x;
        this.ghostDrawXs[i] = mirror ? 2 * origin.x - x : x;
      }
      drawGhosts(ctx, this.ghosts, this.style, this.ghostDrawXs, this.ghostCount);
    }
    this.trail.render(ctx, this.trailStyle);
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
