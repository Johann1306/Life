/**
 * Machine à états finie générique et typée (T-006).
 *
 * Principe : les états sont des `S extends string` (union de chaînes, pas
 * d'enum). Chaque état est un {@link StateDef} optionnel (callbacks de cycle
 * de vie, durée en frames, cible de sortie). Aucun graphe de transitions
 * n'est déclaré : toute transition est possible par défaut, un
 * {@link StateMachine.setGuard} peut filtrer.
 *
 * Sémantique de `update(dt)` (dt = {@link TIMING.fixedDt}, pas fixe) :
 * - `elapsed` est incrémenté de `dt * 60` frames ;
 * - tout `setState` marque une transition *pending* appliquée en fin du
 *   prochain `update()` (jamais deux bascules dans un même step) ; un
 *   `setState` appelé hors `update` n'est effectif qu'au step suivant ;
 * - si l'état courant a une `duration` et que `elapsed >= duration`, la
 *   transition vers `next ?? defaultState` est aussi appliquée en fin de step ;
 * - l'`update` du nouvel état n'est PAS appelé pendant le step de la
 *   transition : il tourne à partir du step suivant. `enter`/`exit` sont
 *   appelées immédiatement à la bascule (fin du step).
 * - `setState(état courant)` = no-op ; `setState(état inconnu)` = throw ;
 * - l'`enter` de l'état initial (avec `from = null`) est déclenché
 *   paresseusement au premier `update()` ou premier `setState()`.
 *
 * Exemple d'usage — attaque du Fighter en 12 frames :
 *
 * ```ts
 * type FighterState = 'IDLE' | 'WALK' | 'CROUCH' | 'JUMP' | 'ATTACK_STARTUP'
 *   | 'ATTACK_ACTIVE' | 'ATTACK_RECOVERY' | 'HITSTUN' | 'BLOCKSTUN' | 'RUSH' | 'KO';
 *
 * const fsm = new StateMachine<FighterState>('IDLE', 'IDLE');
 * fsm.addState('IDLE', {});
 * fsm.addState('ATTACK_STARTUP', { duration: 4, next: 'ATTACK_ACTIVE' });
 * fsm.addState('ATTACK_ACTIVE',  { duration: 3, next: 'ATTACK_RECOVERY' });
 * fsm.addState('ATTACK_RECOVERY',{ duration: 5, next: 'IDLE' });
 *
 * // IDLE --(attaque)--> STARTUP(4f) -> ACTIVE(3f) -> RECOVERY(5f) -> IDLE
 * // soit exactement 12 frames de transition automatique.
 * if (fsm.current === 'IDLE' && attackPressed) fsm.setState('ATTACK_STARTUP');
 * fsm.update(TIMING.fixedDt);
 * ```
 *
 * Les états durés enchaînés (STARTUP → ACTIVE → RECOVERY) se déclarent sans
 * explosion de types : chaque état n'indique que sa durée et sa cible.
 */

import { TIMING } from '../config/GameConfig';

/** Définition optionnelle d'un état. Toutes les propriétés sont facultatives. */
export interface StateDef<S extends string> {
  /** Appelé à l'entrée dans l'état ; `from` vaut `null` pour l'état initial. */
  readonly enter?: (from: S | null) => void;
  /** Appelé à chaque `update()` pendant lequel l'état est actif. */
  readonly update?: (dt: number, elapsed: number) => void;
  /** Appelé à la sortie de l'état, avec la cible de la transition. */
  readonly exit?: (to: S) => void;
  /** Durée de l'état en frames à 60 Hz ; absent = infini (pas d'auto-sortie). */
  readonly duration?: number;
  /** État cible quand la `duration` est écoulée ; sinon `defaultState`. */
  readonly next?: S;
}

/**
 * Machine à états finie typée. Voir l'exemple en tête de fichier.
 * @typeParam S Union de chaînes des noms d'états.
 */
export class StateMachine<S extends string> {
  private readonly defs = new Map<S, StateDef<S>>();
  /** Définition vide (état non déclaré) : évite tout `!` et toute allocation. */
  private readonly emptyDef: StateDef<S> = {};
  private readonly initial: S;
  private readonly fallback: S;
  private guard: ((from: S, to: S) => boolean) | null = null;
  private state: S;
  private frames = 0;
  private pending: S | null = null;
  /** `true` tant que l'`enter` de l'état initial (from = `null`) n'a pas eu lieu. */
  private initialEnterDone = false;

  /**
   * @param initial État en cours à la construction (et cible de `reset()`).
   * @param defaultState Cible des auto-transitions d'états durés sans `next`
   *   et de `setState` d'un état inconnu sans `force`. Défaut : `initial`.
   */
  constructor(initial: S, defaultState?: S) {
    this.initial = initial;
    this.fallback = defaultState ?? initial;
    this.state = initial;
  }

  /** Enregistre (ou remplace) la définition d'un état. Chaînable. */
  addState(name: S, def: StateDef<S>): this {
    this.defs.set(name, def);
    return this;
  }

  /** État courant. */
  get current(): S {
    return this.state;
  }

  /** Temps passé dans l'état courant, en secondes (frames / 60). */
  get elapsed(): number {
    return this.frames / TIMING.fixedStepHz;
  }

  /** `true` si l'état courant ne peut pas sortir tout seul (ni durée, ni `next`). */
  get isLast(): boolean {
    const def = this.defs.get(this.state) ?? this.emptyDef;
    return def.duration === undefined && def.next === undefined;
  }

  /**
   * Installe le filtre de transitions. Appelé avant chaque bascule ;
   * retourner `false` annule la transition. `setState(x, true)` court-circuite.
   */
  setGuard(guard: (from: S, to: S) => boolean): void {
    this.guard = guard;
  }

  /**
   * Demande une transition vers `next`.
   * - Même état que `current` : no-op.
   * - État jamais déclaré via `addState` : `throw` si `force` est faux, sinon
   *   bascule avec une définition vide (documenté, pour les transitions forcées).
   * - Refusé par le guard (et `force` faux) : no-op.
   * - Pendant un `update()` : la bascule est différée à la fin du step.
   * @param force Court-circuite le guard et l'inconnu.
   */
  setState(next: S, force = false): void {
    if (next === this.state) return;
    if (!force && !this.defs.has(next)) {
      throw new Error(`StateMachine: état inconnu "${next}" (non déclaré via addState)`);
    }
    if (!force && this.guard !== null && !this.guard(this.state, next)) return;
    this.flushInitialEnter();
    this.pending = next;
  }

  /** `true` si la transition `from → to` serait autorisée (guard + état connu). */
  canTransition(from: S, to: S): boolean {
    if (from === to) return false;
    if (!this.defs.has(to)) return false;
    return this.guard === null || this.guard(from, to);
  }

  /**
   * Pas de simulation. Incrémente l'horloge de l'état, appelle son `update`,
   * puis applique éventuellement la transition en attente (ou l'auto-sortie
   * d'un état duré) en fin de step.
   * @param dt Pas de temps en secondes (typiquement `TIMING.fixedDt`).
   */
  update(dt: number): void {
    this.flushInitialEnter();
    this.frames += dt * TIMING.fixedStepHz;
    const def = this.defs.get(this.state) ?? this.emptyDef;
    def.update?.(dt, this.elapsed);

    const target: S | null = this.pending ?? this.autoTarget(def);
    this.pending = null;
    if (target !== null && target !== this.state) this.apply(target);
  }

  /**
   * Revient à l'état initial (callbacks de cycle de vie appelées comme pour
   * une transition normale : exit(initial) puis enter(initial)).
   */
  reset(): void {
    this.pending = null;
    this.setState(this.initial, true);
    if (this.pending !== null) {
      const target = this.pending;
      this.pending = null;
      this.apply(target);
    }
  }

  /** Déclenche une seule fois l'`enter` de l'état initial, avec `from = null`. */
  private flushInitialEnter(): void {
    if (this.initialEnterDone) return;
    this.initialEnterDone = true;
    (this.defs.get(this.state) ?? this.emptyDef).enter?.(null);
  }

  /** Cible d'auto-transition d'un état duré écoulé, sinon `null`. */
  private autoTarget(def: StateDef<S>): S | null {
    if (def.duration === undefined) return null;
    return this.frames >= def.duration ? (def.next ?? this.fallback) : null;
  }

  /** Bascule immédiate : exit(from) → enter(to), horloge remise à zéro. */
  private apply(to: S): void {
    const from = this.state;
    const fromDef = this.defs.get(from) ?? this.emptyDef;
    const toDef = this.defs.get(to) ?? this.emptyDef;
    this.state = to;
    this.frames = 0;
    fromDef.exit?.(to);
    toDef.enter?.(from);
  }
}
