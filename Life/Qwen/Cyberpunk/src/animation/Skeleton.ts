/**
 * Squelette du stickman (T-007) : pose par défaut, copie sûre et rendu néon
 * deux passes (glow additif puis trait plein).
 */
import { ANIMATION, RENDER, SKELETON } from '../config/GameConfig';
import type { JointId } from '../config/GameConfig';
import type { Vec2 } from '../core/Math';

/**
 * Squash/stretch global d'un stickman (V2.1) : `x` = échelle horizontale,
 * `y` = échelle verticale, 1 = neutre. Appliqué autour du hip au rendu.
 */
export type Squash = { x: number; y: number };

/**
 * Positions de toutes les articulations d'un stickman, plus un squash/stretch
 * global optionnel (`squash`, absent = neutre {1, 1}).
 */
export type Skeleton = Record<JointId, Vec2> & { squash?: Squash };

/** Style de rendu du squelette (couleurs néon, épaisseur, échelle, origine). */
export type SkeletonStyle = {
  /** Couleur du trait principal (os). */
  core: string;
  /** Couleur du halo néon. */
  glow: string;
  /** Épaisseur du trait (px écran). */
  lineWidth: number;
  /** Échelle unités logiques → px écran. */
  scale: number;
  /** Origine à l'écran (position du hip en px). */
  origin: Vec2;
  /** Flou du glow (shadowBlur) ; défaut RENDER.glowBlur. */
  glowBlur?: number;
};

/** Paires d'articulations reliées par un os. */
const BONES: readonly [JointId, JointId][] = [
  ['head', 'neck'],
  ['neck', 'spine'],
  ['spine', 'hip'],
  ['shoulderL', 'neck'],
  ['shoulderR', 'neck'],
  ['elbowL', 'shoulderL'],
  ['elbowR', 'shoulderR'],
  ['handL', 'elbowL'],
  ['handR', 'elbowR'],
  ['kneeL', 'hipL'],
  ['kneeR', 'hipR'],
  ['footL', 'kneeL'],
  ['footR', 'kneeR'],
  ['hipL', 'hip'],
  ['hipR', 'hip'],
];

/**
 * Crée une copie fraîche de la pose par défaut (le squelette n'expose jamais
 * l'objet de configuration directement).
 * @returns Nouveau squelette, indépendant de SKELETON.defaultPose.
 */
export function defaultSkeleton(): Skeleton {
  const out = {} as Skeleton;
  for (const id of SKELETON.jointIds) {
    const p = SKELETON.defaultPose[id];
    out[id] = { x: p.x, y: p.y };
  }
  return out;
}

/**
 * Dessine une copie « fantôme » du squelette (V2.2) : trait additif unique,
 * sans glow ni transformation, à alpha donné. Sert aux ghosts de dash et de
 * finisher (V2.4/V2.6). Aucune `save`/`restore`, aucun `translate`/`scale`.
 * @param ctx Contexte canvas cible.
 * @param joints Positions des articulations (unités logiques).
 * @param style Style de rendu (seul `glow`, `lineWidth`, `scale` et `origin` sont lus).
 * @param alpha Opacité de la copie (0..1).
 * @param originX Abscisse d'origine de la copie en px écran (défaut
 *   `style.origin.x`). Permet de décaler les fantômes dans le sens du
 *   mouvement sans muter le style partagé.
 */
export function drawGhost(
  ctx: CanvasRenderingContext2D,
  joints: Skeleton,
  style: SkeletonStyle,
  alpha: number,
  originX = style.origin.x,
): void {
  if (alpha <= 0) return;
  const px = (id: JointId): number => originX + joints[id].x * style.scale;
  const py = (id: JointId): number => style.origin.y + joints[id].y * style.scale;

  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = style.glow;
  ctx.lineWidth = style.lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  for (const [a, b] of BONES) {
    ctx.moveTo(px(a), py(a));
    ctx.lineTo(px(b), py(b));
  }
  ctx.arc(px('head'), py('head'), SKELETON.headRadius * style.scale, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/**
 * Dessine `N` copies fantômes d'un historique de poses (V2.2) : la copie la
 * plus récente est la plus opaque ({@link ANIMATION.ghostAlphaNear} →
 * {@link ANIMATION.ghostAlphaFar}). Aucune allocation si `poses` est pré-alloué.
 * @param ctx Contexte canvas cible.
 * @param poses Historique de poses, du plus ancien au plus récent (seules les
 *   `count` premières entrées sont enregistrées ; le reste est du buffer mort).
 * @param style Style de rendu (voir {@link drawGhost}).
 * @param xs Abscisses d'origine (px écran) de chaque copie, dans le même ordre
 *   que `poses` (défaut : toutes à `style.origin.x`, i.e. superposées au corps).
 * Seules les `count` PREMIÈRES entrées de `poses` sont dessinées : un buffer
 * pré-alloué (slots non encore écrits, souvent remplis d'une pose idle) ne
 * produit pas de bonhomme fantôme figé au point de spawn.
 * @param count Nombre de fantômes réellement enregistrés à dessiner (défaut :
 *   {@link ANIMATION.ghostCount}, borné à `poses.length`).
 */
export function drawGhosts(
  ctx: CanvasRenderingContext2D,
  poses: readonly Skeleton[],
  style: SkeletonStyle,
  xs?: readonly number[],
  count: number = Math.min(poses.length, ANIMATION.ghostCount),
): void {
  const n = Math.max(0, Math.min(count, poses.length));
  const near = ANIMATION.ghostAlphaNear;
  const far = ANIMATION.ghostAlphaFar;
  for (let k = 0; k < n; k++) {
    const pose = poses[k];
    if (pose === undefined) continue;
    // k = 0 → l'entrée la plus ancienne (faible alpha) ; k = n-1 → la plus
    // récente (alpha fort).
    const t = n <= 1 ? 0 : 1 - k / (n - 1);
    drawGhost(ctx, pose, style, far + (near - far) * t, xs?.[k]);
  }
}

/**
 * Dessine le squelette : halo néon additif (pass 1) puis trait plein (pass 2),
 * tête en cercle.
 * @param ctx Contexte canvas cible.
 * @param joints Positions des articulations (unités logiques).
 * @param style Style de rendu (couleurs, épaisseur, échelle, origine).
 */
export function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  joints: Skeleton,
  style: SkeletonStyle,
): void {
  const px = (id: JointId): number => style.origin.x + joints[id].x * style.scale;
  const py = (id: JointId): number => style.origin.y + joints[id].y * style.scale;

  ctx.save();
  // Squash/stretch global autour du hip (origine) : sx ≠ 1 étire/comprime en x,
  // sy ≠ 1 en y. Neutre (1, 1) → aucune transformation (rétro-compatibilité).
  const squash = joints.squash;
  const sx = squash?.x ?? 1;
  const sy = squash?.y ?? 1;
  if (sx !== 1 || sy !== 1) {
    ctx.translate(style.origin.x, style.origin.y);
    ctx.scale(sx, sy);
    ctx.translate(-style.origin.x, -style.origin.y);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Tracé unique du chemin (os + tête), dessiné deux fois.
  ctx.beginPath();
  for (const [a, b] of BONES) {
    ctx.moveTo(px(a), py(a));
    ctx.lineTo(px(b), py(b));
  }
  ctx.arc(px('head'), py('head'), SKELETON.headRadius * style.scale, 0, Math.PI * 2);

  // Pass 1 : glow additif.
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = style.glow;
  ctx.lineWidth = style.lineWidth;
  ctx.shadowColor = style.glow;
  ctx.shadowBlur = style.glowBlur ?? RENDER.glowBlur;
  ctx.stroke();

  // Pass 2 : trait plein.
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = style.core;
  ctx.shadowBlur = 0;
  ctx.stroke();

  ctx.restore();
}