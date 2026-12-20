import { RESOLUTION, RENDER, UI } from '../config/GameConfig';
import { PALETTE } from '../config/Colors';
import type { Scene } from './Scene';

/**
 * Écran-titre : fond sombre et titre néon double glow (rose puis cyan).
 * Scène purement visuelle, sans état simulé.
 */
export class TitleScene implements Scene {
  private readonly ctx: CanvasRenderingContext2D;

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
  }

  update(_dt: number): void {
    // Rien à simuler.
  }

  render(_alpha: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = PALETTE.deepBlack;
    ctx.fillRect(0, 0, RESOLUTION.width, RESOLUTION.height);

    ctx.save();
    ctx.font = RENDER.titleFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.shadowColor = PALETTE.titlePink;
    ctx.shadowBlur = RENDER.glowBlur;
    ctx.fillStyle = PALETTE.titlePink;
    ctx.fillText(UI.titleText, RESOLUTION.width / 2, RESOLUTION.height / 2);

    ctx.shadowColor = PALETTE.titleCyan;
    ctx.shadowBlur = RENDER.glowBlur;
    ctx.fillStyle = PALETTE.titleCyan;
    ctx.fillText(UI.titleText, RESOLUTION.width / 2, RESOLUTION.height / 2);
    ctx.restore();
  }
}