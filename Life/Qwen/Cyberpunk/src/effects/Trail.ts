/**
 * Traînées lumineuses des membres rapides (V2.2) : conserve les `ANIMATION.trailFrames`
 * dernières positions de chaque extrémité (mains, pieds, tête) dont la vitesse
 * dépasse {@link ANIMATION.trailSpeedPx} px/frame, et les dessine en fondu avec
 * le composite `'lighter'` (additif).
 *
 * Contrat « zéro allocation par frame » : tous les buffers sont pré-alloués au
 * constructeur ; {@link Trail.push} et {@link Trail.render} n'allouent rien.
 *
 * Exemple :
 *   const trail = new Trail();
 *   trail.push(animator.currentPose()); // chaque frame
 *   trail.render(ctx, { color: palette.glow, lineWidth: 2, scale, origin });
 */
import { ANIMATION, SKELETON } from '../config/GameConfig';
import type { JointId } from '../config/GameConfig';
import type { Skeleton } from '../animation/Skeleton';
import type { Vec2 } from '../core/Math';

/** Articulations suivies par une traînée (extrémités mobiles). */
const TRAIL_JOINTS: readonly JointId[] = ['handL', 'handR', 'footL', 'footR', 'head'];

/** Style de rendu d'une traînée. */
export type TrailStyle = {
  /** Couleur du trait (typiquement le glow du combattant). */
  color: string;
  /** Épaisseur de base du trait (px écran). */
  lineWidth: number;
  /** Échelle unités logiques → px écran. */
  scale: number;
  /** Origine à l'écran (position du hip en px). */
  origin: Vec2;
};

/** Suivi d'une articulation : buffer circulaire de positions + drapeau « rapide ». */
type Track = {
  /** Positions (unités logiques), pré-allouées. */
  readonly points: Vec2[];
  /** Nombre de positions valides dans `points` (0..maxFrames). */
  count: number;
  /** Index d'écriture circulaire. */
  head: number;
  /** `true` si l'articulation est actuellement assez rapide. */
  fast: boolean;
};

/**
 * Traînées des membres rapides : voir l'en-tête du fichier.
 */
export class Trail {
  private readonly maxFrames: number;
  private readonly tracks: Track[];
  private readonly speedThreshold: number;
  /** Position de l'articulation au frame précédent (suivi de vitesse). */
  private readonly prev: Vec2[];
  private anyFast = false;

  /**
   * @param maxFrames Nombre de frames de traînée conservées (défaut
   *   {@link ANIMATION.trailFrames}).
   * @param speedThresholdPx Vitesse (px écran / frame) minimale pour tracer.
   */
  constructor(maxFrames: number = ANIMATION.trailFrames, speedThresholdPx: number = ANIMATION.trailSpeedPx) {
    this.maxFrames = Math.max(1, maxFrames);
    this.speedThreshold = Math.max(0, speedThresholdPx);
    this.tracks = TRAIL_JOINTS.map(() => ({
      points: Array.from({ length: this.maxFrames }, () => ({ x: 0, y: 0 })),
      count: 0,
      head: 0,
      fast: false,
    }));
    this.prev = TRAIL_JOINTS.map(() => ({ x: 0, y: 0 }));
  }

  /**
   * Enregistre la pose courante : chaque articulation dont le déplacement
   * (px écran) dépasse le seuil voit sa traînée s'alimenter ; une articulation
   * lente voit sa traînée s'effacer. Aucune allocation.
   * @param pose Pose courante (positions en unités logiques).
   */
  push(pose: Skeleton): void {
    this.anyFast = false;
    for (let i = 0; i < TRAIL_JOINTS.length; i++) {
      const id = TRAIL_JOINTS[i] as JointId;
      const track = this.tracks[i] as Track;
      const prev = this.prev[i] as Vec2;
      const joint = pose[id];
      const dx = (joint.x - prev.x) * this.speedScale();
      const dy = (joint.y - prev.y) * this.speedScale();
      prev.x = joint.x;
      prev.y = joint.y;
      const fast = Math.hypot(dx, dy) >= this.speedThreshold;
      track.fast = fast;
      if (fast) {
        this.anyFast = true;
        track.points[track.head] = track.points[track.head] ?? { x: 0, y: 0 };
        const slot = track.points[track.head] as Vec2;
        slot.x = joint.x;
        slot.y = joint.y;
        track.head = (track.head + 1) % this.maxFrames;
        track.count = Math.min(track.count + 1, this.maxFrames);
      } else {
        track.count = 0;
        track.head = 0;
      }
    }
  }

  /** Facteur px écran → unités logiques (inverse de {@link SKELETON.px}). */
  private speedScale(): number {
    return SKELETON.px;
  }

  /** `true` si au moins une articulation trace actuellement. */
  get isEmpty(): boolean {
    return !this.anyFast;
  }

  /** Efface toutes les traînées (changement d'état, téléportation). */
  clear(): void {
    for (const track of this.tracks) {
      track.count = 0;
      track.head = 0;
      track.fast = false;
    }
    this.anyFast = false;
  }

  /**
   * Dessine les traînées : polyligne par articulation rapide, composite
   * `'lighter'`, alpha décroissant vers la position la plus ancienne. Aucune
   * allocation, aucun `save`/`restore`, aucune transformation.
   * @param ctx Contexte canvas cible.
   * @param style Style de trait (couleur, épaisseur, échelle, origine).
   */
  render(ctx: CanvasRenderingContext2D, style: TrailStyle): void {
    if (this.isEmpty) return;
    const ox = style.origin.x;
    const oy = style.origin.y;
    const s = style.scale;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = style.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const prevAlpha = ctx.globalAlpha;
    for (const track of this.tracks) {
      if (!track.fast || track.count < 2) continue;
      // Positions de la plus ancienne à la plus récente.
      const start = (track.head - track.count + this.maxFrames * 2) % this.maxFrames;
      let px = 0;
      let py = 0;
      for (let k = 0; k < track.count; k++) {
        const slot = track.points[(start + k) % this.maxFrames] as Vec2;
        const x = ox + slot.x * s;
        const y = oy + slot.y * s;
        if (k === 0) {
          ctx.beginPath();
          ctx.moveTo(x, y);
        } else {
          ctx.globalAlpha = ((k + 1) / track.count) * 0.6;
          ctx.lineWidth = style.lineWidth * ((k + 1) / track.count);
          ctx.lineTo(x, y);
        }
        px = x;
        py = y;
      }
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = style.lineWidth;
      ctx.lineTo(px, py);
      ctx.stroke();
    }
    ctx.globalAlpha = prevAlpha;
    ctx.globalCompositeOperation = 'source-over';
  }
}