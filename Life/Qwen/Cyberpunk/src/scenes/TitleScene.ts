import { RESOLUTION, RENDER, UI } from '../config/GameConfig';
import { FIGHTER_PALETTES, PALETTE } from '../config/Colors';
import { defaultSkeleton, drawSkeleton } from '../animation/Skeleton';
import type { Skeleton } from '../animation/Skeleton';
import { Fighter, NEUTRAL_INPUT } from '../entities/Fighter';
import type { InputState } from '../entities/Fighter';
import { Stickman } from '../entities/Stickman';
import type { Scene } from './Scene';

/**
 * Écran-titre : fond sombre, stickman néon P1 et titre néon double glow
 * (rose puis cyan). Scène purement visuelle, sans état simulé.
 *
 * Démonstration T-011 : avec l'URL `?stickmen`, deux combattants (rouge-
 * magenta et cyan-jaune) sont simulés et rendus via {@link Stickman} ; une
 * entrée cyclique (marche, saut, accroupi, garde, attaque, rush) permet de
 * voir toutes les poses. Sans ce drapeau, le comportement est inchangé.
 */
export class TitleScene implements Scene {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly skeleton: Skeleton = defaultSkeleton();
  /** Combattants + stickmen de la démo (créées uniquement avec ?stickmen). */
  private demo: { f: Fighter; s: Stickman }[] | null = null;
  /** Entrées de la démo (objet réutilisé, pas d'allocation par frame). */
  private demoInput: InputState = { ...NEUTRAL_INPUT };
  private demoTime = 0;

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
    if (new URLSearchParams(globalThis.location?.search ?? '').has('stickmen')) {
      const p1 = new Fighter('p1', 480, 1);
      const p2 = new Fighter('p2', 800, -1);
      p1.opponent = p2;
      p2.opponent = p1;
      this.demo = [
        { f: p1, s: new Stickman(p1, FIGHTER_PALETTES[0]) },
        { f: p2, s: new Stickman(p2, FIGHTER_PALETTES[1]) },
      ];
    }
  }

  update(dt: number): void {
    if (this.demo === null) return;
    this.demoTime += dt;
    this.cycleInput(this.demoInput, this.demoTime);
    for (const { f, s } of this.demo) {
      f.applyInput(this.demoInput);
      f.update(dt);
      s.update(dt);
    }
    const d = this.demo;
    const a = d?.[0];
    const b = d?.[1];
    if (a !== undefined && b !== undefined) Fighter.resolvePushOut(a.f, b.f);
  }

  /**
   * Entrée cyclique de la démo : cycle de 6 secondes (`t` est exprimé en
   * secondes, pas en frames) ; les deux joueurs partagent la même entrée.
   * @param input Objet d'entrée réutilisé (muté en place).
   * @param t Temps écoulé depuis le début de la démo, en secondes.
   */
  private cycleInput(input: InputState, t: number): void {
    const c = t % 6;
    input.moveRight = c >= 0 && c < 1.5;
    input.moveLeft = false;
    input.jump = c >= 2 && c < 2.05;
    input.crouch = c >= 3 && c < 4;
    input.blockHigh = c >= 4 && c < 5;
    input.special = c >= 5 && c < 5.05;
    input.rush = false;
  }

  render(_alpha: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = PALETTE.deepBlack;
    ctx.fillRect(0, 0, RESOLUTION.width, RESOLUTION.height);

    if (this.demo !== null) {
      for (const { s } of this.demo) s.render(ctx);
    }

    drawSkeleton(ctx, this.skeleton, {
      core: FIGHTER_PALETTES[0].core,
      glow: FIGHTER_PALETTES[0].glow,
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
