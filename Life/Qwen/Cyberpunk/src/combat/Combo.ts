/**
 * Compteur de combo (T-015). Module pur, sans DOM, Node-importable.
 *
 * Un {@link ComboTracker} suit la chaîne de coups enchaînés d'un combattant :
 * incrémenté à chaque impact non bloqué ({@link ComboTracker.onHit}), remis à
 * zéro par expiration du délai sans impact (`COMBO.comboTimeout` frames,
 * comptées par {@link ComboTracker.update}) ou par interruption explicite
 * ({@link ComboTracker.onDrop}). {@link ComboTracker.canCancel} borne la
 * fenêtre de cancel : frames actives du move + `COMBO.cancelRecoveryFrames`
 * frames de recovery.
 */
import { COMBO } from '../config/GameConfig';
import type { Move } from './Move';

/**
 * Suit le nombre de coups enchaînés d'un combattant (timeout compté en frames).
 */
export class ComboTracker {
  private countValue = 0;
  /** Frames écoulées depuis le dernier impact (comptées par {@link update}). */
  private sinceHit = 0;
  private readonly timeoutFrames: number;

  /**
   * @param timeoutFrames frames sans impact avant retombe à 0 (défaut
   *   `COMBO.comboTimeout`).
   */
  constructor(timeoutFrames: number = COMBO.comboTimeout) {
    this.timeoutFrames = timeoutFrames;
  }

  /** Nombre de coups du combo courant. */
  get count(): number {
    return this.countValue;
  }

  /**
   * Fenêtre de cancel d'un move : frames actives + `COMBO.cancelRecoveryFrames`
   * frames de recovery, fenêtre semi-ouverte `[startup, startup + active +
   * COMBO.cancelRecoveryFrames)`.
   * @param move move en cours.
   * @param frame frame courante du move (0 = première frame, convention Hitbox).
   * @returns true si un coup peut annuler la recovery de `move` à cette frame.
   */
  canCancel(move: Move, frame: number): boolean {
    return frame >= move.startup && frame < move.startup + move.active + COMBO.cancelRecoveryFrames;
  }

  /** Incrémente le compteur (impact non bloqué) et remet le délai à zéro. */
  onHit(): void {
    this.countValue += 1;
    this.sinceHit = 0;
  }

  /** Remet le compteur à zéro (whiff, timeout, interruption). */
  onDrop(): void {
    this.countValue = 0;
    this.sinceHit = 0;
  }

  /**
   * Avance d'une frame le délai sans impact ; appelle {@link onDrop} quand le
   * timeout est atteint. No-op si le compteur est déjà à 0.
   */
  update(): void {
    if (this.countValue === 0) return;
    this.sinceHit += 1;
    if (this.sinceHit >= this.timeoutFrames) this.onDrop();
  }

  /** Remet tout à l'état initial (nouvelle partie). */
  reset(): void {
    this.onDrop();
  }
}
