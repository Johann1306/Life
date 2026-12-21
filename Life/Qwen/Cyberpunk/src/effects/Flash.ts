/**
 * Flash plein écran (T-017).
 * Overlay coloré bref : `trigger(color, frames)` remplace l'état courant
 * (blanc sur impact lourd, rouge sur dégât), alpha décroissant par frame
 * (`SCREEN_FX.flashDecay`) puis coupé sous `SCREEN_FX.flashKillAlpha`.
 * La couleur est fournie par l'appelant (PALETTE) : aucun littéral couleur ici.
 */
import { RESOLUTION, SCREEN_FX } from '../config/GameConfig';
import { PALETTE } from '../config/Colors';

/** Overlay de flash plein écran : alpha + décroissance par frame. */
export class Flash {
  /** Alpha normalisé courant (0 = éteint). */
  private a = 0;
  /** Multiplicateur de décroissance par frame. */
  private decay = SCREEN_FX.flashDecay;
  /** Couleur de l'overlay. */
  private color: string = PALETTE.white;
  /** Vie restante du flash en frames (traçabilité). */
  private life = 0;

  /** Alpha normalisé courant (lecture seule, 0..1). */
  get alpha(): number {
    return this.a;
  }

  /** Vie restante du flash en frames (lecture seule). */
  get lifeFrames(): number {
    return this.life;
  }

  /**
   * Remplace l'état du flash (pas d'addition : le dernier trigger gagne).
   * @param color Couleur de l'overlay (string opaque ou rgba(), issue de PALETTE).
   * @param frames Durée nominale du flash en frames (stockée pour traçabilité).
   */
  trigger(color: string, frames: number): void {
    this.a = 1;
    this.decay = SCREEN_FX.flashDecay;
    this.color = color;
    this.life = frames;
  }

  /** Applique la décroissance d'une frame (à appeler une fois par tick fixe). */
  update(): void {
    if (this.a <= 0) return;
    this.a *= this.decay;
    if (this.life > 0) this.life--;
    if (this.a < SCREEN_FX.flashKillAlpha) this.a = 0;
  }

  /** Dessine l'overlay plein écran si alpha > 0 (rien sinon). */
  render(ctx: CanvasRenderingContext2D): void {
    if (this.a <= 0) return;
    ctx.save();
    ctx.globalAlpha = this.a * SCREEN_FX.flashMaxAlpha;
    ctx.fillStyle = this.color;
    ctx.fillRect(0, 0, RESOLUTION.width, RESOLUTION.height);
    ctx.restore();
  }

  /** Éteint le flash (fin de round, reset). */
  reset(): void {
    this.a = 0;
    this.life = 0;
  }
}
