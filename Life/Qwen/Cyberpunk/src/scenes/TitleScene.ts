import { RESOLUTION, RENDER, UI } from '../config/GameConfig';
import { P1_PALETTE, PALETTE } from '../config/Colors';
import { defaultSkeleton, drawSkeleton } from '../animation/Skeleton';
import type { Skeleton } from '../animation/Skeleton';
import type { Scene } from './Scene';

/**
 * Écran-titre : fond sombre, stickman néon P1 et titre néon double glow
 * (rose puis cyan). Scène purement visuelle, sans état simulé.
 */
export class TitleScene implements Scene {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly skeleton: Skeleton = defaultSkeleton();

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

    drawSkeleton(ctx, this.skeleton, {
      core: P1_PALETTE.core,
      glow: P1_PALETTE.glow,
      lineWidth: RENDER.limbWidth,
      scale: 120,
      origin: { x: 200, y: 500 },
    });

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
