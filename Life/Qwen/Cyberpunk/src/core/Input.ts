import { codesFor, PREVENT_DEFAULT_CODES } from '../ui/InputMap';
import type { ActionId, PlayerId } from '../ui/InputMap';

/**
 * Entrées clavier multi-joueurs. Suit l'état « enfoncé » par code physique
 * (`event.code`) et produit des edges (`justPressed` / `justReleased`) par
 * action de jeu. Les mappings touches → actions sont centralisés dans
 * `InputMap.ts` ; P1 et P2 sont stockés séparément et n'interfèrent jamais.
 *
 * Contrat d'usage : `clearEdges()` doit être appelé exactement une fois par
 * pas de simulation (jamais dans le rendu), typiquement juste après
 * `scene.update(dt)` dans `Game`. Un edge vit donc exactement un update step.
 *
 * Aucun accès à `window` au niveau module : la cible d'écoute est injectée
 * (défaut `window`), ce qui permet d'importer ce module sous Node pour tests.
 */
export class Input {
  private readonly target: EventTarget;
  private readonly onKeyDown: (e: Event) => void;
  private readonly onKeyUp: (e: Event) => void;
  private readonly onBlur: () => void;

  /** Codes physiques actuellement enfoncés. */
  private readonly held = new Set<string>();
  /** Codes physiques pressés depuis le dernier `clearEdges()`. */
  private readonly pressed = new Set<string>();
  /** Codes physiques relâchés depuis le dernier `clearEdges()`. */
  private readonly released = new Set<string>();

  /**
   * @param target Cible des écouteurs (`window` par défaut ; un `EventTarget`
   *   quelconque pour les tests).
   */
  constructor(target: EventTarget = window) {
    this.target = target;
    this.onKeyDown = (e: Event): void => {
      const key = e as KeyboardEvent;
      const code = key.code;
      if (key.repeat) return;
      if (PREVENT_DEFAULT_CODES.has(code)) e.preventDefault();
      this.held.add(code);
      this.pressed.add(code);
      this.released.delete(code);
    };
    this.onKeyUp = (e: Event): void => {
      const code = (e as KeyboardEvent).code;
      // Un keyup sans keydown préalable (focus perdu entre-temps) ne crée pas
      // d'edge "pressé" ; seul l'edge de relâchement est enregistré.
      this.held.delete(code);
      this.released.add(code);
    };
    this.onBlur = (): void => this.reset();
    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('blur', this.onBlur);
  }

  /** `true` si l'action du joueur est maintenue (un de ses codes est enfoncé). */
  isHeld(player: PlayerId, action: ActionId): boolean {
    return this.matches(this.held, player, action);
  }

  /**
   * `true` si l'action du joueur a été pressée depuis le dernier
   * `clearEdges()` (edge d'un seul update step). Ne consomme pas l'edge.
   */
  justPressed(player: PlayerId, action: ActionId): boolean {
    return this.matches(this.pressed, player, action);
  }

  /**
   * `true` si l'action du joueur a été relâchée depuis le dernier
   * `clearEdges()` (edge d'un seul update step). Ne consomme pas l'edge.
   */
  justReleased(player: PlayerId, action: ActionId): boolean {
    return this.matches(this.released, player, action);
  }

  /** Consomme tous les edges (`pressed` et `released`). 1× par update step. */
  clearEdges(): void {
    this.pressed.clear();
    this.released.clear();
  }

  /** Vide tout l'état (touches tenues + edges) sans retirer les écouteurs. */
  reset(): void {
    this.held.clear();
    this.clearEdges();
  }

  /** Retire les écouteurs et vide l'état. À appeler à la destruction du jeu. */
  destroy(): void {
    this.target.removeEventListener('keydown', this.onKeyDown);
    this.target.removeEventListener('keyup', this.onKeyUp);
    this.target.removeEventListener('blur', this.onBlur);
    this.reset();
  }

  /** `true` si au moins un des codes de l'action est présent dans `codes`. */
  private matches(codes: ReadonlySet<string>, player: PlayerId, action: ActionId): boolean {
    for (const code of codesFor(player, action)) {
      if (codes.has(code)) return true;
    }
    return false;
  }
}
