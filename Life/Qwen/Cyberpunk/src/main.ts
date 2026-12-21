/**
 * Point d'entrée : instancie le Game, affiche le menu principal (T-021) ou
 * l'écran-titre de démo (`?stickmen`) et lance la boucle.
 *
 * Navigation (T-022) : une seule instance de MenuScene est créée et conservée ;
 * 'solo' et 'twoPlayers' remplacent la scène par un FightScene. Le délai de fin
 * de match est géré par le FightScene (FIGHT_SCENE.matchEndDelayFrames) qui
 * appelle `onBack` une fois ; comme Échap, `onBack` renvoie au menu via
 * `game.setScene(menu)`.
 */
import { Game } from './core/Game';
import { TitleScene } from './scenes/TitleScene';
import { MenuScene } from './scenes/MenuScene';
import { FightScene } from './scenes/FightScene';
import type { MenuItemId } from './scenes/MenuScene';
import { createAudioManager } from './audio/AudioManager';

const canvas = document.querySelector<HTMLCanvasElement>('#game');
if (!canvas) {
  throw new Error('Canvas #game introuvable');
}

const game = new Game(canvas);

/** Gestionnaire audio partagé (menu + combats). */
const audio = createAudioManager();

/** Menu principal (instance unique, réutilisée à chaque retour). */
let menu: MenuScene | null = null;

/**
 * Retourne au menu principal (Échap en combat, fin de match).
 */
function backToMenu(): void {
  if (!menu) {
    menu = new MenuScene(game.ctx, game.input, {
      onSelect: onMenuSelect,
      onQuit: () => game.stop(),
    }, audio);
  }
  game.setScene(menu);
}

/**
 * Lance un combat ('solo' et 'twoPlayers' partagent le même FightScene :
 * l'IA du joueur 2 en mode solo est TODO T-024).
 * @param _item Option du menu ('solo' ou 'twoPlayers').
 */
function startFight(_item: MenuItemId): void {
  game.setScene(new FightScene(game.ctx, game.input, {
    audio,
    onMatchEnd: () => { /* délai de fin de match géré par le FightScene → onBack */ },
    onBack: backToMenu,
  }));
}

/**
 * Action du menu principal.
 * @param item Option validée (solo, deux joueurs, options, quitter).
 */
function onMenuSelect(item: MenuItemId): void {
  if (item === 'quit') {
    game.stop();
    return;
  }
  if (item === 'solo' || item === 'twoPlayers') {
    startFight(item);
    return;
  }
  // 'options' : placeholder pour l'instant.
}
if (new URLSearchParams(globalThis.location?.search ?? '').has('stickmen')) {
  game.setScene(new TitleScene(game.ctx));
} else {
  backToMenu();
}
game.start();

// Exposé pour les tests de bout en bout (tests/e2e.mjs).
declare global {
  interface Window {
    /** Instance du jeu (tests e2e). */
    __game: Game;
  }
}
window.__game = game;