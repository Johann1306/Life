/** Point d'entrée : instancie le Game, affiche l'écran-titre et lance la boucle. */
import { Game } from './core/Game';
import { TitleScene } from './scenes/TitleScene';

const canvas = document.querySelector<HTMLCanvasElement>('#game');
if (!canvas) {
  throw new Error('Canvas #game introuvable');
}

const game = new Game(canvas);
game.setScene(new TitleScene(game.ctx));
game.start();

// Exposé pour les tests de bout en bout (tests/e2e.mjs).
declare global {
  interface Window {
    /** Instance du jeu (tests e2e). */
    __game: Game;
  }
}
window.__game = game;