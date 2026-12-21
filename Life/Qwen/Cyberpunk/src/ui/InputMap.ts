/** Identifiant d'un joueur (1 = gauche du clavier, 2 = pavé numérique). */
export type PlayerId = 'p1' | 'p2';

/** Action de jeu abstraite, indépendante de la touche physique pressée. */
export type ActionId =
  | 'moveLeft' | 'moveRight' | 'jump' | 'crouch'
  | 'punchHigh' | 'punchLow' | 'kickHigh' | 'kickLow'
  | 'blockHigh' | 'blockLow' | 'special' | 'rush'
  | 'menuUp' | 'menuDown' | 'menuConfirm' | 'menuBack';

/**
 * Table centralisée des mappings touches → actions, indexée par joueur puis
 * action. Chaque action liste un ou plusieurs `event.code` (plusieurs codes
 * par action, ex. `ShiftLeft` + `ShiftRight`). Données seules : aucun accès
 * au DOM, importable tel quel sous Node pour les tests.
 */
export const INPUT_MAP: Readonly<Record<PlayerId, Readonly<Record<ActionId, readonly string[]>>>> = {
  p1: {
    moveLeft: ['KeyA'],
    moveRight: ['KeyD'],
    jump: ['KeyW'],
    crouch: ['KeyS'],
    punchHigh: ['KeyF'],
    punchLow: ['KeyG'],
    kickHigh: ['KeyR'],
    kickLow: ['KeyT'],
    blockHigh: ['KeyV'],
    blockLow: ['KeyB'],
    special: ['Space'],
    rush: ['ShiftLeft', 'ShiftRight'],
    // Actions de menu (T-021) : identiques pour P1 et P2 (un seul menu à la fois).
    menuUp: ['ArrowUp', 'KeyW'],
    menuDown: ['ArrowDown', 'KeyS'],
    menuConfirm: ['Enter', 'NumpadEnter', 'Space'],
    menuBack: ['Escape'],
  },
  p2: {
    moveLeft: ['ArrowLeft'],
    moveRight: ['ArrowRight'],
    jump: ['ArrowUp'],
    crouch: ['ArrowDown'],
    punchHigh: ['Numpad1'],
    punchLow: ['Numpad2'],
    kickHigh: ['Numpad3'],
    kickLow: ['Numpad4'],
    blockHigh: ['Numpad5'],
    blockLow: ['Numpad6'],
    special: ['Numpad0'],
    rush: ['NumpadEnter'],
    // Actions de menu (T-021) : identiques pour P1 et P2 (un seul menu à la fois).
    menuUp: ['ArrowUp', 'KeyW'],
    menuDown: ['ArrowDown', 'KeyS'],
    menuConfirm: ['Enter', 'NumpadEnter', 'Space'],
    menuBack: ['Escape'],
  },
};

/**
 * Codes `event.code` dont le comportement par défaut du navigateur est neutralisé
 * (`preventDefault`) quand l'Input les reçoit : la barre d'espace (scroll de
 * page), les flèches (scroll), les modificateurs Shift et le pavé numérique.
 */
export const PREVENT_DEFAULT_CODES: ReadonlySet<string> = new Set([
  'Space',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'ShiftLeft', 'ShiftRight',
  'Numpad0', 'Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'Numpad5', 'Numpad6',
  'NumpadEnter',
]);

/**
 * Codes touchés mappés à une action pour le joueur donné (tableau vide si le
 * joueur ou l'action est inconnu). Utilisé par `Input` pour la résolution
 * code → action.
 */
export function codesFor(player: PlayerId, action: ActionId): readonly string[] {
  return INPUT_MAP[player]?.[action] ?? [];
}
