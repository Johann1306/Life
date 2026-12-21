/**
 * Screen shake caméra (T-017).
 * Amplitude scalaire unique, déclenchée par `trigger(intensityPx)` (max au
 * lieu d'addition : un shake ne s'éteint jamais en cours), décroissance
 * exponentielle par frame (`SCREEN_FX.shakeDecay`) puis coupée sous
 * `SCREEN_FX.shakeKillPx`. Aucun littéral couleur, aucune allocation par frame :
 * les offsets sont des scalaires tirés via `randRange`.
 */
import { SCREEN_FX } from '../config/GameConfig';
import { randRange } from '../core/Math';

/** Secousse de caméra : amplitude + décroissance exponentielle. */
export class ScreenShake {
  /** Amplitude courante en pixels. */
  private amp = 0;

  /** Amplitude courante en pixels (lecture seule). */
  get amplitude(): number {
    return this.amp;
  }

  /**
   * Déclenche (ou renforce) un shake : conserve la plus grande amplitude,
   * n'éteint jamais un shake en cours.
   * @param intensityPx Amplitude souhaitée en pixels (ex. 4..8 pour un coup lourd).
   */
  trigger(intensityPx: number): void {
    this.amp = Math.max(this.amp, intensityPx);
  }

  /** Applique la décroissance exponentielle d'une frame (à appeler une fois par tick fixe). */
  update(): void {
    if (this.amp <= 0) return;
    this.amp *= SCREEN_FX.shakeDecay;
    if (this.amp < SCREEN_FX.shakeKillPx) this.amp = 0;
  }

  /** Décalage caméra X de la frame courante, dans [-amplitude, +amplitude] (0 si éteint). */
  getOffsetX(): number {
    return this.amp <= 0 ? 0 : randRange(-this.amp, this.amp);
  }

  /** Décalage caméra Y de la frame courante, dans [-amplitude, +amplitude] (0 si éteint). */
  getOffsetY(): number {
    return this.amp <= 0 ? 0 : randRange(-this.amp, this.amp);
  }

  /** Éteint immédiatement le shake (fin de round, reset). */
  reset(): void {
    this.amp = 0;
  }
}
