/**
 * Hitbox / hurtbox (T-013). Module de détection pure, sans DOM, Node-importable.
 *
 * Repères monde : AABB `Box` en coordonnées monde, coin supérieur gauche,
 * y croît vers le bas. Les `HitboxSpec` d'un move sont relatives aux pieds du
 * fighter (x positif = vers l'avant) et sont miroitées selon le facing ici.
 */
import type { HitboxSpec, Move, MoveLevel } from './Move';
import { HITBOX } from '../config/GameConfig';

/** AABB monde : coin supérieur gauche `(x, y)`, dimensions `w × h` (y croît vers le bas). */
export type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

/** Zone corporelle touchée. */
export type HitZone = 'head' | 'torso' | 'legs';

/** Trois zones de vulnérabilité d'un fighter debout. */
export type HurtboxSet = {
  /** Carré de la tête : `[feetY - bodyHeight - 2*headRadius, feetY - bodyHeight]`. */
  readonly head: Box;
  /** Corps : `[feetY - bodyHeight, feetY - attackHeight]`. */
  readonly torso: Box;
  /** Jambes : `[feetY - attackHeight, feetY]`. */
  readonly legs: Box;
};

/** État offensif d'un fighter : move courant et frame courante (0 = première frame). */
export type AttackState = { readonly move: Move | null; readonly frame: number };

/** Source d'une hitbox offensive, structurelle (un `Fighter` (T-014) la satisfait). */
export type HitboxSource = {
  /** X monde des pieds. */
  readonly x: number;
  /** Y monde des pieds. */
  readonly y: number;
  /** 1 = regarde à droite, -1 = gauche. */
  readonly facing: 1 | -1;
  readonly attack: AttackState;
};

/**
 * Frame active ? Fenêtre semi-ouverte `[startup, startup + active)`.
 * @param a état offensif (move null → jamais actif).
 */
export function isActiveFrame(a: AttackState): boolean {
  return a.move !== null && a.frame >= a.move.startup && a.frame < a.move.startup + a.move.active;
}

/**
 * Convertit une `HitboxSpec` (relative aux pieds, x avant) en AABB monde.
 * Miroir : facing 1 → bord gauche = `src.x + s.x` ; facing -1 → bord droit = `src.x - s.x`.
 * @param s spec relative au fighter.
 * @param src position monde et facing.
 * @return AABB monde.
 */
export function specToWorld(s: HitboxSpec, src: { readonly x: number; readonly y: number; readonly facing: 1 | -1 }): Box {
  const left = src.facing === 1 ? src.x + s.x : src.x - s.x - s.w;
  return { x: left, y: src.y + s.y, w: s.w, h: s.h };
}

/**
 * Hitbox offensive active d'une source, ou null (pas de move, frame hors fenêtre active).
 * @param src source (position, facing, move courant).
 */
export function getActiveHitbox(src: HitboxSource): Box | null {
  const move = src.attack.move;
  if (move === null || !isActiveFrame(src.attack)) return null;
  return specToWorld(move.hitbox, src);
}

/**
 * Intersection de deux AABB (intersection ouverte : bords qui se touchent = pas de chevauchement).
 */
export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Hurtbox d'un fighter debout, centrée sur x, symétrique (`_facing` ignoré : le set ne dépend
 * pas du sens, le miroir se fait sur la hitbox offensive via specToWorld).
 * @param x centre monde.
 * @param feetY y monde des pieds.
 */
export function buildHurtboxSet(x: number, feetY: number, _facing: 1 | -1): HurtboxSet {
  const w = HITBOX.bodyWidth;
  const left = x - w / 2;
  const top = feetY - HITBOX.bodyHeight;
  const legsTop = feetY - HITBOX.attackHeight;
  return {
    head: { x: left, y: top - HITBOX.headRadius * 2, w, h: HITBOX.headRadius * 2 },
    torso: { x: left, y: top, w, h: HITBOX.bodyHeight - HITBOX.attackHeight },
    legs: { x: left, y: legsTop, w, h: HITBOX.attackHeight },
  };
}

/**
 * Zone touchée par une hitbox offensive, selon le niveau de l'attaque.
 * `low` → jambes uniquement ; `high` → tête ou torse. Ordre de test : head, torso, legs.
 * @param hitbox AABB monde de l'attaquant (déjà miroitée).
 * @param hurtboxes hurtbox de la victime.
 * @param level niveau de l'attaque.
 * @return zone touchée ou null.
 */
export function checkHit(hitbox: Box, hurtboxes: HurtboxSet, level: MoveLevel): HitZone | null {
  if (level === 'low') return overlaps(hitbox, hurtboxes.legs) ? 'legs' : null;
  if (overlaps(hitbox, hurtboxes.head)) return 'head';
  if (overlaps(hitbox, hurtboxes.torso)) return 'torso';
  return null;
}