/**
 * Point d'entrée : instancie le Game, affiche le menu principal (T-021) ou
 * l'écran-titre de démo (`?stickmen`) et lance la boucle.
 *
 * Navigation (T-022, T-025) : une seule instance de MenuScene est créée et
 * conservée ; 'solo' et 'twoPlayers' remplacent la scène par un FightScene.
 * Le délai de fin de match est géré par le FightScene (matchEndDelayFrames)
 * qui appelle `onMatchEnd` (stocke le résultat) puis `onBack` une fois.
 * `onBack` ouvre le ResultScene si un résultat de match est en attente, sinon
 * il renvoie au menu (Échap pendant le combat → Menu, pas Result).
 */
import { Game } from './core/Game';
import { TitleScene } from './scenes/TitleScene';
import { MenuScene } from './scenes/MenuScene';
import { FightScene, type MatchResult } from './scenes/FightScene';
import { ResultScene } from './scenes/ResultScene';
import { AI } from './config/GameConfig';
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
/** Écran de résultat (instance unique, réutilisée à chaque retour). */
let result: ResultScene | null = null;
/** Option du menu ayant lancé le dernier combat ('solo' / 'twoPlayers'). */
let lastFightItem: MenuItemId = 'solo';
/** Résultat du dernier match terminé (`null` = aucun, ex. Échap en combat). */
let lastMatchResult: MatchResult | null = null;

/**
 * Retourne au menu principal et efface le résultat de match en attente
 * (Échap pendant le combat → Menu, pas Result).
 */
function backToMenu(): void {
  lastMatchResult = null;
  if (!menu) {
    menu = new MenuScene(game.ctx, game.input, {
      onSelect: onMenuSelect,
      onQuit: () => game.stop(),
    }, audio);
  }
  game.setScene(menu);
}

/**
 * Après un combat : ouvre le ResultScene si un résultat de match est en
 * attente (fin de match), sinon retourne au menu (Échap pendant le combat).
 */
function afterMatch(): void {
  const r = lastMatchResult;
  if (r === null) {
    backToMenu();
    return;
  }
  lastMatchResult = null;
  // Nouvelle instance à chaque match : `options.result` est figé à la
  // construction. Pas de fuite : l'ancienne est détachable dès que le
  // `Game.setScene` la remplace (aucun listener ni timer dans ResultScene).
  result = new ResultScene(game.ctx, game.input, {
    result: r,
    onReplay: () => startFight(lastFightItem),
    onMenu: backToMenu,
  }, audio);
  game.setScene(result);
}

/**
 * Lance un combat ('solo' et 'twoPlayers' partagent le même FightScene :
 * en mode solo, l'IA (T-024) pilote le joueur 2 au niveau
 * {@link AI.defaultDifficulty}).
 * @param item Option du menu ('solo' ou 'twoPlayers').
 */
function startFight(item: MenuItemId): void {
  lastFightItem = item;
  lastMatchResult = null;
  game.setScene(new FightScene(game.ctx, game.input, {
    ai: item === 'solo' ? AI.defaultDifficulty : null,
    audio,
    onMatchEnd: (r: MatchResult) => { lastMatchResult = r; },
    onBack: afterMatch,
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