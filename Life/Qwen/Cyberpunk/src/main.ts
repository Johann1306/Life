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