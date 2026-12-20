import { RESOLUTION } from '../config/GameConfig';
import type { Scene } from '../scenes/Scene';
import { Input } from './Input';
import { Loop } from './Loop';

/**
 * Orchestrateur du jeu : possède le canvas, le contexte 2D, la boucle à pas
 * fixe et la scène courante.
 *
 * Usage :
 * ```ts
 * const game = new Game(canvas);
 * game.setScene(new TitleScene(game));
 * game.start();
 * ```
 */
export class Game {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly loop: Loop;
  readonly input: Input;

  private scene: Scene | null = null;

  /**
   * @param canvas Canvas cible (redimensionné à `RESOLUTION` logique).
   * @throws Si le contexte 2D est indisponible.
   */
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.width = RESOLUTION.width;
    canvas.height = RESOLUTION.height;

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexte 2D indisponible');
    this.ctx = ctx;

    this.input = new Input();

    this.loop = new Loop(
      (dt) => {
        this.scene?.update(dt);
        this.input.clearEdges();
      },
      (alpha) => this.render(alpha),
    );
  }

  /** Délègue le rendu à la scène courante (invoqué par la Loop). */
  private render(alpha: number): void {
    this.scene?.render(alpha);
  }

  /** Scène courante (`null` si aucune). */
  getScene(): Scene | null {
    return this.scene;
  }

  /** Remplace la scène courante (gère `exit` / `enter`). */
  setScene(scene: Scene | null): void {
    if (this.scene === scene) return;
    this.scene?.exit?.();
    this.scene = scene;
    this.scene?.enter?.();
  }

  /** Démarre la boucle de jeu. */
  start(): void {
    this.loop.start();
  }

  /** Arrêt propre : boucle stoppée, scène quittée et entrées remises à zéro. */
  stop(): void {
    this.loop.stop();
    this.input.reset();
    this.scene?.exit?.();
    this.scene = null;
  }
}