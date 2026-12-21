/**
 * Palette cyberpunk centralisée (T-003).
 * Toutes les couleurs du jeu vivent ici ; aucun autre module ne doit définir
 * de littéral couleur.
 */

/** Palette de couleurs d'un combattant (corps, halo, accent UI). */
export type FighterPalette = {
  /** Couleur principale du corps (os du stickman). */
  readonly core: string;
  /** Couleur du glow néon (shadowBlur). */
  readonly glow: string;
  /** Couleur d'accent (particules, jauge, flash). */
  readonly accent: string;
};

/** Palette générale de l'interface et du décor. */
export const PALETTE = {
  /** Cyan néon (#00ffff). */
  cyan: '#00ffff',
  /** Magenta néon (#ff00ff). */
  magenta: '#ff00ff',
  /** Jaune néon (#ffff00). */
  yellow: '#ffff00',
  /** Violet électrique. */
  violet: '#8a2be2',
  /** Noir profond (fond de scène). */
  deepBlack: '#05030d',
  /** Blanc pur (texte, flash). */
  white: '#ffffff',
  /** Rouge dégât (barre de vie, dégâts). */
  damageRed: '#ff2040',
  /** Cyan doux du titre (hérité de l'écran-titre). */
  titleCyan: '#00f0ff',
  /** Rose néon du titre (hérité de l'écran-titre). */
  titlePink: '#ff2bd6',
  /** Haut du ciel de l'arène (T-023), violet-noir. */
  arenaSkyTop: '#0b0620',
  /** Silhouette des immeubles lointains de l'arène (T-023). */
  arenaSkylineFar: '#120a2e',
  /** Silhouette des immeubles proches de l'arène (T-023). */
  arenaSkylineNear: '#1c0f3d',
  /** Ligne d'horizon du ciel de l'arène (T-023), violet sombre. */
  arenaHorizon: '#1b1040',
  /** Fond du sol réfléchissant de l'arène, premier plan (T-023). */
  arenaFloorTop: '#0a0818',
  /** Halo du sol réfléchissant près de l'horizon (T-023). */
  arenaFloorGlow: '#1a0f33',
  /** Fond (rail) d'une barre de vie du HUD. */
  hudTrack: '#120820',
  /** Traîne de dégâts (ghost) d'une barre de vie du HUD. */
  hudGhost: '#5a1030',
  /** Option de menu non sélectionnée (cyan atténué par alpha). */
  menuIdle: '#00f0ff',
  /** Option de menu sélectionnée (magenta néon, comme le titre). */
  menuSelected: '#ff2bd6',
} as const;

/** Palette du joueur 1 : rouge-magenta. */
export const P1_PALETTE: FighterPalette = {
  core: PALETTE.damageRed,
  glow: PALETTE.magenta,
  accent: PALETTE.yellow,
};

/** Palette du joueur 2 : cyan-jaune. */
export const P2_PALETTE: FighterPalette = {
  core: PALETTE.cyan,
  glow: PALETTE.cyan,
  accent: PALETTE.yellow,
};

/** Palettes indexées par numéro de joueur (1 ou 2). */
export const FIGHTER_PALETTES: readonly [FighterPalette, FighterPalette] = [
  P1_PALETTE,
  P2_PALETTE,
];
