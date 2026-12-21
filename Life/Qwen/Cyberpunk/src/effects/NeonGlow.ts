/**
 * Glow néon cyberpunk (T-018).
 * Helpers de dessin à double passe (halo additif flouté + core net) pour les
 * lignes, cercles et textes : composite `lighter` + `shadowBlur` sur le halo,
 * `source-over` + `shadowBlur = 0` sur le core.
 *
 * Contrat global :
 * - `ctx` n'est jamais stocké (passé en argument à chaque appel) ;
 * - aucune allocation par frame (auc objet/closure créé dans ces fonctions) ;
 * - aucun littéral couleur : `glow`/`core` viennent de l'appelant (Colors.ts) ;
 * - compatible `exactOptionalPropertyTypes` : lecture des optionnels via `??`.
 */
import { RENDER, NEON } from '../config/GameConfig';

/** Style néon d'un élément dessiné (couleurs fournies par l'appelant). */
export type NeonStyle = {
  /** Couleur du halo (glow flouté, composite `lighter`). */
  readonly glow: string;
  /** Couleur du core (trait/texte net par-dessus le halo). */
  readonly core: string;
  /** Flou du halo (shadowBlur) ; défaut `RENDER.glowBlur` (lignes/cercles) ou `NEON.textBlur` (texte). */
  readonly blur?: number;
  /** Épaisseur du core (lignes/cercles) ; défaut `RENDER.limbWidth`. Le halo vaut core × `NEON.haloWidthMultiplier`. */
  readonly width?: number;
  /** Police du texte ; défaut `RENDER.uiFont`. */
  readonly font?: string;
  /** Alignement horizontal du texte ; défaut `'center'`. */
  readonly align?: CanvasTextAlign;
  /** Alignement vertical du texte ; défaut `'middle'`. */
  readonly baseline?: CanvasTextBaseline;
};

/**
 * Dessine une ligne néon (halo additif flouté + core net, un seul chemin).
 * @param ctx Contexte 2D canvas.
 * @param x1 Abscisse du point de départ.
 * @param y1 Ordonnée du point de départ.
 * @param x2 Abscisse du point d'arrivée.
 * @param y2 Ordonnée du point d'arrivée.
 * @param style Couleurs néon et épaisseur/flou optionnels.
 * @returns void (aucune valeur ; le dessin est appliqué directement au contexte).
 */
export function drawNeonLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  style: NeonStyle,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = style.width ?? RENDER.limbWidth;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  // Halo : additif + flou.
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineWidth = (style.width ?? RENDER.limbWidth) * NEON.haloWidthMultiplier;
  ctx.strokeStyle = style.glow;
  ctx.shadowColor = style.glow;
  ctx.shadowBlur = style.blur ?? RENDER.glowBlur;
  ctx.stroke();
  // Core : net, par-dessus.
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineWidth = style.width ?? RENDER.limbWidth;
  ctx.strokeStyle = style.core;
  ctx.shadowBlur = 0;
  ctx.stroke();
  ctx.restore();
}

/**
 * Dessine un cercle néon (contour uniquement, jamais rempli).
 * Contrat : `stroke()` deux fois (halo puis core), aucun `fill()` — le disque
 * reste transparent pour laisser briller le fond.
 * @param ctx Contexte 2D canvas.
 * @param cx Abscisse du centre.
 * @param cy Ordonnée du centre.
 * @param r Rayon.
 * @param style Couleurs néon et épaisseur/flou optionnels.
 * @returns void.
 */
export function drawNeonCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  style: NeonStyle,
): void {
  ctx.save();
  ctx.lineWidth = style.width ?? RENDER.limbWidth;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  // Halo : additif + flou.
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineWidth = (style.width ?? RENDER.limbWidth) * NEON.haloWidthMultiplier;
  ctx.strokeStyle = style.glow;
  ctx.shadowColor = style.glow;
  ctx.shadowBlur = style.blur ?? RENDER.glowBlur;
  ctx.stroke();
  // Core : net, par-dessus.
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineWidth = style.width ?? RENDER.limbWidth;
  ctx.strokeStyle = style.core;
  ctx.shadowBlur = 0;
  ctx.stroke();
  ctx.restore();
}

/**
 * Dessine un texte néon (halo additif flouté + core net, deux `fillText`).
 * @param ctx Contexte 2D canvas.
 * @param text Texte à dessiner.
 * @param x Abscisse d'ancrage.
 * @param y Ordonnée d'ancrage.
 * @param style Couleurs néon, police et alignements optionnels.
 * @returns void.
 */
export function drawNeonText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  style: NeonStyle,
): void {
  ctx.save();
  ctx.font = style.font ?? RENDER.uiFont;
  ctx.textAlign = style.align ?? 'center';
  ctx.textBaseline = style.baseline ?? 'middle';
  // Halo : additif + flou.
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = style.glow;
  ctx.shadowColor = style.glow;
  ctx.shadowBlur = style.blur ?? NEON.textBlur;
  ctx.fillText(text, x, y);
  // Core : net, par-dessus.
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = style.core;
  ctx.shadowBlur = 0;
  ctx.fillText(text, x, y);
  ctx.restore();
}
