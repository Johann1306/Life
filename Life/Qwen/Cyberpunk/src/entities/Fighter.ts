/**
 * Entité combattant : physique + machine à états (T-010).
 *
 * Unités : toutes les constantes de {@link PHYSICS} sont en **pixels et frames
 * à 60 Hz**. `update(dt)` convertit `dt` (secondes) en frames via
 * `dt * TIMING.fixedStepHz` ; avec `dt = TIMING.fixedDt` chaque appel vaut
 * exactement 1 frame.
 *
 * Repère : `x` croît vers la droite, `y` croît vers le bas, `y = PHYSICS.groundY`
 * est le sol (position des pieds). `facing` vaut `1` (regarde à droite) ou
 * `-1` (regarde à gauche).
 *
 * Convention de knockback (`takeHit`) : `knockback.x > 0` repousse la victime
 * **vers l'arrière par rapport à son propre facing**, soit
 * `vx = -knockback.x * facing`. `knockback.y` (négatif = vers le haut) remplace
 * directement `vy` quand il est non nul.
 *
 * Les entrées ({@link InputState}) sont des états tenus ; `jump`, `rush` et
 * `special` sont traités en front montant (false → true entre deux
 * `applyInput`), donc tenir une touche ne déclenche qu'une seule action. Le
 * rush est en plus borné par un cooldown interne (`STATE_TIMING.rush + rushInvuln`).
 */
import { FIGHTER, PHYSICS, RESOLUTION, STATE_TIMING, TIMING } from '../config/GameConfig';
import { approach, clamp } from '../core/Math';
import { StateMachine } from '../core/StateMachine';
import type { PlayerId } from '../ui/InputMap';

/** États logiques d'un combattant. */
export type FighterState =
  | 'IDLE' | 'WALK' | 'CROUCH' | 'JUMP' | 'ATTACK'
  | 'HITSTUN' | 'BLOCKSTUN' | 'RUSH' | 'KO';

/**
 * Entrées d'un joueur pour une frame : états tenus. `jump`, `rush` et
 * `special` sont déclenchés par le Fighter sur front montant (false → true) :
 * les tenir ne répète pas l'action.
 */
export interface InputState {
  moveLeft: boolean;
  moveRight: boolean;
  jump: boolean;
  crouch: boolean;
  blockHigh: boolean;
  blockLow: boolean;
  special: boolean;
  rush: boolean;
}

/** Entrées neutres (rien pressé). */
export const NEUTRAL_INPUT: InputState = {
  moveLeft: false, moveRight: false, jump: false, crouch: false,
  blockHigh: false, blockLow: false, special: false, rush: false,
};

/** États « libres » : movement, saut, rush et attaque placeholder autorisés. */
const GROUNDED_FREE: readonly FighterState[] = ['IDLE', 'WALK', 'CROUCH'];

/**
 * Combattant : position, vélocité, facing, santé et FSM.
 * Aucune dépendance au DOM : testable sous Node.
 */
export class Fighter {
  readonly playerId: PlayerId;
  /** Ordonnée du pied gauche (abscisse `x`, ordonnée `y` = sol au repos). */
  x: number;
  y: number;
  vx = 0;
  vy = 0;
  /** `1` = regarde à droite, `-1` = regarde à gauche. */
  facing: 1 | -1;
  health: number;
  /** `true` si une garde haute/basse est tenue au sol (résolu en T-014). */
  blocking = false;
  /** Adversaire (mis en place par le système de combat) ; sert au facing auto. */
  opponent: Fighter | null = null;

  private readonly fsm: StateMachine<FighterState>;
  private readonly initialFacing: 1 | -1;
  private readonly initialX: number;
  /** Direction de marche tenue par le dernier `applyInput` (0 = aucune). */
  private moveDir = 0;
  /** Cooldown (frames) empêchant le rush tenu de se relancer sans pause. */
  private rushCooldown = 0;
  /** Valeurs des booleans `jump`/`rush`/`special` au dernier `applyInput` (edges). */
  private prevJump = false;
  private prevRush = false;
  private prevSpecial = false;

  /**
   * @param playerId Identifiant du joueur.
   * @param x Abscisse initiale (px).
   * @param facing Orientation initiale (±1).
   */
  constructor(playerId: PlayerId, x: number, facing: 1 | -1) {
    this.playerId = playerId;
    this.x = x;
    this.y = PHYSICS.groundY;
    this.facing = facing;
    this.initialFacing = facing;
    this.initialX = x;
    this.health = FIGHTER.maxHealth;
    this.fsm = new StateMachine<FighterState>('IDLE', 'IDLE');
    this.declareStates();
  }

  /** État logique courant. */
  get state(): FighterState {
    return this.fsm.current;
  }

  /** `true` si les pieds sont au sol. */
  get grounded(): boolean {
    return this.y >= PHYSICS.groundY;
  }

  /** `true` si le combattant peut enchaîner une action libre (IDLE/WALK/CROUCH). */
  get isActionable(): boolean {
    return GROUNDED_FREE.includes(this.fsm.current);
  }

  /**
   * Entrées de la frame courante. Ignorées en HITSTUN/BLOCKSTUN/KO.
   * Gère marche (avant/arrière), saut, accroupi, contrôle aérien, rush (avec
   * cooldown) et l'attaque placeholder (`special`, remplacé en T-012).
   * `jump`/`rush`/`special` agissent sur front montant uniquement.
   */
  applyInput(input: InputState): void {
    const s = this.fsm.current;
    if (s === 'HITSTUN' || s === 'BLOCKSTUN' || s === 'KO') {
      this.moveDir = 0;
      this.blocking = false;
      this.syncEdges(input);
      return;
    }
    this.blocking = this.grounded && (input.blockHigh || input.blockLow);
    const dir = (input.moveRight ? 1 : 0) - (input.moveLeft ? 1 : 0);
    this.moveDir = 0;

    if (s === 'RUSH') {
      this.syncEdges(input);
      // Dash imposé : la vélocité est celle du rush, l'input est ignoré.
      this.vx = this.facing * PHYSICS.rushSpeed;
      return;
    }

    if (!this.grounded) {
      // Contrôle aérien : rapproche `vx` de la cible sans jamais la dépasser
      // (dir = 0 → `vx` conservé : knockback et airFriction restent actifs).
      if (dir !== 0) {
        const target = dir * PHYSICS.walkSpeed * PHYSICS.airControl;
        this.vx = approach(this.vx, target, Math.abs(target - this.vx));
      }
      this.fsm.setState('JUMP');
      this.syncEdges(input);
      return;
    }

    if (input.crouch) {
      this.fsm.setState('CROUCH');
    } else if (dir !== 0) {
      this.vx = dir === this.facing ? PHYSICS.walkSpeed * dir : PHYSICS.walkBackSpeed * dir;
      this.moveDir = dir;
      this.fsm.setState('WALK');
    } else {
      this.fsm.setState('IDLE');
    }

    // Actions déclenchées sur front montant (false → true) uniquement.
    const jumpEdge = input.jump && !this.prevJump;
    const rushEdge = input.rush && !this.prevRush;
    const specialEdge = input.special && !this.prevSpecial;
    this.syncEdges(input);

    if (jumpEdge && !input.crouch) {
      this.vy = PHYSICS.jumpVelocity;
      this.moveDir = 0;
      this.fsm.setState('JUMP');
      return;
    }

    if (rushEdge && this.isActionable && this.rushCooldown <= 0) {
      this.rushCooldown = STATE_TIMING.rush + STATE_TIMING.rushInvuln;
      this.fsm.setState('RUSH');
      return;
    }

    if (specialEdge && this.isActionable) {
      this.fsm.setState('ATTACK');
    }
  }

  /** Mémorise les booleans d'action de la frame pour détecter les front montants. */
  private syncEdges(input: InputState): void {
    this.prevJump = input.jump;
    this.prevRush = input.rush;
    this.prevSpecial = input.special;
  }

  /**
   * Pas de simulation : facing auto, gravité, friction, intégration, murs,
   * atterrissage, puis horloge de la FSM.
   * @param dt Pas de temps en secondes (`TIMING.fixedDt` attendu).
   */
  update(dt: number): void {
    const frames = dt * TIMING.fixedStepHz;
    if (this.rushCooldown > 0) this.rushCooldown -= frames;

    this.autoFace();

    // Horizontal : friction sauf marche tenue au sol ou rush.
    const locked = this.moveDir !== 0 || this.fsm.current === 'RUSH';
    if (!locked) {
      const friction = this.grounded ? PHYSICS.groundFriction : PHYSICS.airFriction;
      this.vx *= Math.pow(friction, frames);
    }
    this.x = clamp(this.x + this.vx * frames, PHYSICS.wallMargin, RESOLUTION.width - PHYSICS.wallMargin);

    // Vertical : gravité puis atterrissage.
    this.vy += PHYSICS.gravity * frames;
    this.y += this.vy * frames;
    if (this.y >= PHYSICS.groundY) {
      this.y = PHYSICS.groundY;
      this.vy = 0;
      if (this.fsm.current === 'JUMP') {
        this.fsm.setState(this.moveDir !== 0 ? 'WALK' : 'IDLE');
      }
    }

    this.fsm.update(dt);
  }

  /**
   * Dégâts + knockback + hitstun. No-op si KO.
   * @param damage Dégâts (positifs).
   * @param knockback `x > 0` repousse vers l'arrière du facing de la victime ;
   *   `y` (négatif = haut) remplace `vy` s'il est non nul.
   * @param hitstun Durée de l'hitstun en frames à 60 Hz.
   */
  takeHit(damage: number, knockback: { x: number; y: number }, hitstun: number): void {
    if (this.fsm.current === 'KO') return;
    this.health = Math.max(0, this.health - damage);
    this.vx = -knockback.x * this.facing;
    if (knockback.y !== 0) this.vy = knockback.y;
    this.moveDir = 0;
    if (this.health <= 0) {
      this.fsm.setState('KO');
      return;
    }
    // Durée d'hitstun propre à ce coup : la définition est remplacée avant la bascule.
    this.fsm.addState('HITSTUN', { duration: hitstun, next: 'IDLE' });
    if (this.fsm.current === 'HITSTUN') {
      // Re-hit pendant l'hitstun : bascule forcé HITSTUN → HITSTUN (no-op sinon)
      // puis `reset()` de la FSM → horloge remise à 0 (l'hitstun est rafraîchi).
      this.fsm.setState('HITSTUN', true);
      this.fsm.reset();
    } else {
      this.fsm.setState('HITSTUN');
    }
  }

  /** Remet le combattant à zéro (début de manche) : position, santé, FSM. */
  reset(): void {
    this.x = this.initialX;
    this.y = PHYSICS.groundY;
    this.vx = 0;
    this.vy = 0;
    this.facing = this.initialFacing;
    this.health = FIGHTER.maxHealth;
    this.blocking = false;
    this.moveDir = 0;
    this.rushCooldown = 0;
    this.fsm.reset();
    this.prevJump = this.prevRush = this.prevSpecial = false;
  }

  /**
   * Pousse deux combattants trop proches pour respecter
   * `PHYSICS.pushOutDistance` : chacun est déplacé de la moitié du
   * chevauchement (`pushOutFactor`) dans des directions opposées, puis borné
   * par les murs. En cas d'excentrés identiques (`dx === 0`), `b` est poussé
   * dans le sens du facing de `a`.
   */
  static resolvePushOut(a: Fighter, b: Fighter): void {
    const dx = b.x - a.x;
    const dist = Math.abs(dx);
    if (dist >= PHYSICS.pushOutDistance) return;
    const shift = (PHYSICS.pushOutDistance - dist) * PHYSICS.pushOutFactor;
    const dir = dx !== 0 ? Math.sign(dx) : a.facing;
    a.x = clamp(a.x - dir * shift, PHYSICS.wallMargin, RESOLUTION.width - PHYSICS.wallMargin);
    b.x = clamp(b.x + dir * shift, PHYSICS.wallMargin, RESOLUTION.width - PHYSICS.wallMargin);
  }

  /** Déclare les 9 états de la FSM. */
  private declareStates(): void {
    this.fsm.addState('IDLE', {});
    this.fsm.addState('WALK', {});
    this.fsm.addState('CROUCH', {});
    this.fsm.addState('JUMP', {});
    this.fsm.addState('ATTACK', { duration: STATE_TIMING.attackPlaceholder, next: 'IDLE' });
    this.fsm.addState('HITSTUN', { duration: STATE_TIMING.lightHitstun, next: 'IDLE' });
    this.fsm.addState('BLOCKSTUN', { duration: STATE_TIMING.blockstunBase, next: 'IDLE' });
    this.fsm.addState('RUSH', { duration: STATE_TIMING.rush, next: 'IDLE' });
    this.fsm.addState('KO', {});
  }

  /** Se tourne vers l'adversaire au sol, hors RUSH/attaque/étourdissement. */
  private autoFace(): void {
    const o = this.opponent;
    if (o === null || !this.grounded) return;
    if (!GROUNDED_FREE.includes(this.fsm.current)) return;
    if (o.x !== this.x) this.facing = o.x > this.x ? 1 : -1;
  }
}
