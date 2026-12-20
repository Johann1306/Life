/**
 * Interface minimale d'une scène : unité de contenu du jeu (écran-titre,
 * combat, résultats...). Le `Game` orchestrateur possède au plus une scène
 * courante et lui délègue la simulation et le rendu.
 */
export interface Scene {
  /** Appelé une fois lors du passage à cette scène (entrées, reset d'état). */
  enter?(): void;
  /** Appelé une fois lors du retrait de cette scène (nettoyage). */
  exit?(): void;
  /** Simulation à pas fixe. */
  update(dt: number): void;
  /** Rendu ; `alpha` = fraction du pas de simulation restant (0..1). */
  render(alpha: number): void;
}