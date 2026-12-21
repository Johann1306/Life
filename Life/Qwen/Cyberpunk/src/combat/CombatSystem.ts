/**
 * Système de combat 1v1 (T-014) : résolution des coups entre deux
 * {@link Fighter}. DOM-free, testable sous Node.
 *
 * Ordre d'une frame ({@link CombatSystem.step}) :
 *  1. hitstop > 0 → décrémentation et gel complet (retour anticipé) ;
 *  2. démarrage des coups depuis les front montants des entrées ;
 *  3. avancée des frames d'attaque ;
 *  4. mise à jour des combattants (`applyInput` + FSM) ;
 *  5. détection A→B puis B→A (hitbox active vs hurtbox) ;
 *  6. résolution (blocage correct → chip + blockstun ; sinon dégâts +
 *     hitstun + hitstop) et auto-dommages du rush ;
 *  7. KO → `onKO` (une seule fois).
 *
 * Les `Move` sont figés : jamais mutés ici.
 */
import { TIMING } from '../config/GameConfig';
import { Fighter, type InputState } from '../entities/Fighter';
import type { AttackState, HitZone } from './Hitbox';
import { buildHurtboxSet, checkHit, getActiveHitbox } from './Hitbox';
import type { Move, MoveId } from './Move';
import { getComboFinisher, MOVES } from './MoveSet';
import { ComboTracker } from './Combo';

/** Événement émis lorsqu'un coup touche (bloqué ou non). */
export type HitEvent = {
  readonly attacker: Fighter;
  readonly victim: Fighter;
  /** Zone touchée (`legs` pour un coup bas, `head`/`torso` sinon). */
  readonly zone: HitZone;
  /** `true` si la victime bloquait au bon niveau. */
  readonly blocked: boolean;
  /** Coup joué (figé). */
  readonly move: Move;
  /** Dégâts effectivement appliqués à la victime. */
  readonly damage: number;
};

/** Mapping bouton d'attaque → `MoveId` (données, pas de constante tunable). */
const BUTTON_MOVES: Readonly<Record<'punchHigh' | 'punchLow' | 'kickHigh' | 'kickLow', MoveId>> = Object.freeze({
  punchHigh: 'HP1',
  punchLow: 'LP1',
  kickHigh: 'HK1',
  kickLow: 'LK1',
});

const BUTTONS = Object.keys(BUTTON_MOVES) as Array<keyof typeof BUTTON_MOVES>;

const NO_ATTACK: AttackState = { move: null, frame: 0 };

/** Attaque en cours pour un combattant : move, frame écoulée, coup déjà porté. */
type AttackRecord = { readonly move: Move; frame: number; hitDone: boolean };

type Listener<T> = (payload: T) => void;

/**
 * Résout les échanges de coups entre deux combattants.
 */
export class CombatSystem {
  private readonly fighters: readonly [Fighter, Fighter];
  /** Attaque en cours par combattant (absente = aucune). */
  private readonly attacks = new Map<Fighter, AttackRecord>();
  /** Frames d'invulnérabilité (rush) par combattant. */
  private readonly invuln = new Map<Fighter, number>();
  /** Snapshot des entrées de la frame précédente (détection des front montants). */
  private readonly prev = new Map<Fighter, InputState>();
  /** Suivi de combo par attaquant (T-015). */
  private readonly trackers = new Map<Fighter, ComboTracker>();
  private hitstopFrames = 0;
  private koFired = false;
  private readonly hitListeners: Listener<HitEvent>[] = [];
  private readonly koListeners: Listener<Fighter>[] = [];

  /**
   * @param fighters couple [joueur 1, joueur 2] ; l'`opponent` de chacun est
   *   câblé ici (facing auto).
   */
  constructor(fighters: readonly [Fighter, Fighter]) {
    this.fighters = fighters;
    const [a, b] = fighters;
    a.opponent = b;
    b.opponent = a;
    for (const f of fighters) {
      this.attacks.delete(f);
      this.invuln.set(f, 0);
      this.prev.set(f, neutralInput());
      this.comboOf(f).reset();
    }
  }

  /** Abonne un listener aux impacts (appelé une fois par coup porté). */
  onHit(cb: Listener<HitEvent>): void {
    this.hitListeners.push(cb);
  }

  /** Abonne un listener au KO (appelé une seule fois par round). */
  onKO(cb: Listener<Fighter>): void {
    this.koListeners.push(cb);
  }

  /**
   * État offensif d'un combattant (move + frame), ou un état vide si aucune
   * attaque. Satisfait la structure `HitboxSource` du module Hitbox.
   */
  attackOf(f: Fighter): AttackState {
    const rec = this.attacks.get(f);
    return rec === undefined ? NO_ATTACK : { move: rec.move, frame: rec.frame };
  }

  /** Frames de hitstop restantes (gel complet). */
  get hitstop(): number {
    return this.hitstopFrames;
  }

  /** Nombre de coups enchaînés (combo) portés par `f` depuis le dernier drop. */
  comboCountOf(f: Fighter): number {
    return this.comboOf(f).count;
  }

  /**
   * Avance la simulation d'une frame à 60 Hz.
   * @param inputs entrées des deux joueurs (états tenus).
   */
  step(inputs: readonly [InputState, InputState]): void {
    if (this.hitstopFrames > 0) {
      this.hitstopFrames -= 1;
      return;
    }
    for (const f of this.fighters) this.invuln.set(f, Math.max(0, (this.invuln.get(f) ?? 0) - 1));

    this.startMoves(inputs);
    this.advanceAttacks();

    const [a, b] = this.fighters;
    a.applyInput(inputs[0]);
    b.applyInput(inputs[1]);
    a.update(TIMING.fixedDt);
    b.update(TIMING.fixedDt);
    this.prev.set(a, copyInput(inputs[0]));
    this.prev.set(b, copyInput(inputs[1]));

    this.detectRush();
    this.resolveHits();
    this.updateCombos();
  }

  /** Réinitialise le round : attaques, hitstop, KO, combattants. */
  reset(): void {
    for (const f of this.fighters) {
      this.attacks.delete(f);
      this.invuln.set(f, 0);
      this.prev.set(f, neutralInput());
      this.comboOf(f).reset();
    }
    this.hitstopFrames = 0;
    this.koFired = false;
    this.fighters[0].reset();
    this.fighters[1].reset();
  }

  /** Front montants des boutons d'attaque → démarrage des coups. */
  private startMoves(inputs: readonly [InputState, InputState]): void {
    const [a, b] = this.fighters;
    this.tryStartMove(a, inputs[0], this.prev.get(a) ?? neutralInput());
    this.tryStartMove(b, inputs[1], this.prev.get(b) ?? neutralInput());
  }

  /** Démarre le move associé à un front montant de bouton, si possible. */
  private tryStartMove(f: Fighter, cur: InputState, was: InputState): void {
    if (f.state === 'KO') return;
    const rec = this.attacks.get(f);
    if (f.state === 'ATTACK' && rec !== undefined) {
      this.tryCancel(f, rec, cur, was);
      return;
    }
    if (!f.isActionable) return;
    for (const button of BUTTONS) {
      if (cur[button] && !was[button]) {
        const rec: AttackRecord = { move: MOVES[BUTTON_MOVES[button]], frame: 0, hitDone: false };
        this.attacks.set(f, rec);
        f.startAttack(rec.move);
        return;
      }
    }
  }

  /** Avance les frames d'attaque ; clôt une attaque quand sa durée totale est écoulée. */
  private advanceAttacks(): void {
    for (const f of this.fighters) {
      const rec = this.attacks.get(f);
      if (rec === undefined) continue;
      rec.frame += 1;
      const total = rec.move.startup + rec.move.active + rec.move.recovery;
      if (rec.frame >= total) {
        this.attacks.delete(f);
        // Coup dans le vide : le combo se termine (T-015).
        if (!rec.hitDone) this.comboOf(f).onDrop();
      }
    }
  }

  /**
   * Cancel (T-015) : front montant d'un bouton pendant la fenêtre de cancel
   * `startup + active + COMBO.cancelRecoveryFrames` → remplace l'attaque en
   * cours par le maillon de chaîne compatible (filtre par préfixe du move id).
   * Pour les variantes 3A/3B : direction avant relative → 'A', sinon 'B'.
   */
  private tryCancel(f: Fighter, rec: AttackRecord, cur: InputState, was: InputState): void {
    for (const button of BUTTONS) {
      if (!cur[button] || was[button]) continue;
      const prefix = BUTTON_MOVES[button].slice(0, 2);
      const targets = rec.move.cancelInto.filter((id) => id.startsWith(prefix));
      if (targets.length === 0) return;
      if (!this.comboOf(f).canCancel(rec.move, rec.frame)) return;
      const forward = (cur.moveRight && f.facing === 1) || (cur.moveLeft && f.facing === -1);
      const base = targets[0] as MoveId;
      const finisher = targets.length === 1
        ? MOVES[base]
        : getComboFinisher(base, forward ? 'A' : 'B');
      this.attacks.set(f, { move: finisher, frame: 0, hitDone: false });
      f.startAttack(finisher);
      return;
    }
  }

  /** Suivi de combo : timeout, puis drop si l'attaquant est stunné/KO. */
  private updateCombos(): void {
    for (const f of this.fighters) {
      const tracker = this.comboOf(f);
      tracker.update();
      if (tracker.count > 0 && (f.state === 'HITSTUN' || f.state === 'KO')) tracker.onDrop();
    }
  }

  /** {@link ComboTracker} d'un combattant, créé à la volée. */
  private comboOf(f: Fighter): ComboTracker {
    let tracker = this.trackers.get(f);
    if (tracker === undefined) {
      tracker = new ComboTracker();
      this.trackers.set(f, tracker);
    }
    return tracker;
  }

  /** Un combattant en RUSH (entré via l'input) porte le move `rush`. */
  private detectRush(): void {
    for (const f of this.fighters) {
      const rec = this.attacks.get(f);
      if (f.state === 'RUSH' && rec === undefined) {
        this.attacks.set(f, { move: MOVES.rush, frame: 0, hitDone: false });
        this.invuln.set(f, MOVES.rush.invulnFrames);
      }
    }
  }

  /** Détection A→B puis B→A, résolution et événements. */
  private resolveHits(): void {
    this.resolveOneHit(0, 1);
    this.resolveOneHit(1, 0);
  }

  /** Détection et résolution d'un seul sens d'attaque. */
  private resolveOneHit(attackerIdx: number, victimIdx: number): void {
    const attacker = this.fighterAt(attackerIdx);
    const victim = this.fighterAt(victimIdx);
    const rec = this.attacks.get(attacker);
    if (rec === undefined || rec.hitDone) return;
    if ((this.invuln.get(victim) ?? 0) > 0 || victim.state === 'KO') return;

    const src = { x: attacker.x, y: attacker.y, facing: attacker.facing, attack: this.attackOf(attacker) };
    const box = getActiveHitbox(src);
    if (box === null) return;
    const hurt = buildHurtboxSet(victim.x, victim.y, victim.facing);
    const zone = checkHit(box, hurt, rec.move.level);
    if (zone === null) return;

    rec.hitDone = true;
    const move = rec.move;
    const blocked = victim.blocking && victim.blockLevel === move.level;
    const damage = blocked ? move.chip : move.damage;
    if (blocked) {
      victim.takeBlockedHit(move.chip, move.knockback, move.blockstun);
    } else {
      victim.takeHit(move.damage, move.knockback, move.hitstun);
      this.comboOf(attacker).onHit();
      this.hitstopFrames = move.hitstop;
      if (move.selfDamage > 0) attacker.takeSelfDamage(move.selfDamage);
    }
    const event: HitEvent = { attacker, victim, zone, blocked, move, damage };
    for (const cb of this.hitListeners) cb(event);
    if (victim.health <= 0 && !this.koFired) {
      this.koFired = true;
      for (const cb of this.koListeners) cb(victim);
    }
  }

  /** Combattant d'un index (0 ou 1). */
  private fighterAt(i: number): Fighter {
    return i === 0 ? this.fighters[0] : this.fighters[1];
  }
}

/** Copie plate d'un `InputState` (snapshot pour la détection d'edge). */
function copyInput(input: InputState): InputState {
  return { ...input };
}

/** Entrées neutres fraîches. */
function neutralInput(): InputState {
  return {
    moveLeft: false, moveRight: false, jump: false, crouch: false,
    blockHigh: false, blockLow: false, special: false, rush: false,
    punchHigh: false, punchLow: false, kickHigh: false, kickLow: false,
  };
}