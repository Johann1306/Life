/**
 * Types de données d'un coup (T-012). Module de types seules : aucun code,
 * aucune dépendance runtime, importable sous Node (Node-importable).
 *
 * Repère d'une hitbox (voir {@link HitboxSpec}) : origine aux pieds du
 * fighter, x positif = vers l'avant, y négatif = vers le haut. T-013 miroite
 * x selon le facing.
 */

import type { SfxName } from '../audio/AudioManager';

/** Identifiant unique d'un coup (18 moves : 4 familles × 4 variantes + special + rush). */
export type MoveId =
  | 'HP1' | 'HP2' | 'HP3A' | 'HP3B'
  | 'LP1' | 'LP2' | 'LP3A' | 'LP3B'
  | 'HK1' | 'HK2' | 'HK3A' | 'HK3B'
  | 'LK1' | 'LK2' | 'LK3A' | 'LK3B'
  | 'special' | 'rush';

/** Niveau d'une attaque : haute (tête + torse) ou basse (jambes). */
export type MoveLevel = 'high' | 'low';

/** Nom du clip d'animation joué pendant le coup. */
export type ClipRef = string;

/**
 * Hitbox d'un coup, relative au fighter.
 * Origine : pieds du fighter ( fighter.x, fighter.y ).
 * `x` : bord proche de la hitbox, positif vers l'avant ; `y` : bord haut
 * (négatif = au-dessus des pieds) ; `w`/`h` : dimensions en px.
 */
export type HitboxSpec = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

/** Définition complète et figée d'un coup. */
export type Move = {
  readonly id: MoveId;
  /** Nom lisible (HUD, debug). */
  readonly name: string;
  /** Frames avant activation de la hitbox. */
  readonly startup: number;
  /** Frames où la hitbox inflige des dégâts. */
  readonly active: number;
  /** Frames de retour à l'idle (vulnérable). */
  readonly recovery: number;
  /** Dégâts infligés à la victime (non bloqué). */
  readonly damage: number;
  /** Dégâts traversant la garde (chip). */
  readonly chip: number;
  /** Hitbox offensive, relative aux pieds du fighter. */
  readonly hitbox: HitboxSpec;
  /** Hitstun infligé à la victime (frames). */
  readonly hitstun: number;
  /** Blockstun infligé à la victime qui bloque (frames). */
  readonly blockstun: number;
  /** Frames d'immobilisation mutuelle sur coup porteur. */
  readonly hitstop: number;
  /** Recul appliqué à la victime (px/frame ; y négatif = vers le haut). */
  readonly knockback: { readonly x: number; readonly y: number };
  /** Coups suivants autorisés en cancel (chaîne). */
  readonly cancelInto: readonly MoveId[];
  /** Clip d'animation à jouer. */
  readonly animation: ClipRef;
  /** Clé SFX de l'impact (typée : une clé inconnue casse la compilation). */
  readonly sfx: SfxName;
  /** Niveau de l'attaque (haute/basse). */
  readonly level: MoveLevel;
  /** true si le coup envoie la victime en l'air (variante A des 3-pcs). */
  readonly launcher: boolean;
  /** Dégâts auto-infligés à l'attaquant (rush). */
  readonly selfDamage: number;
  /** Frames d'invulnérabilité de l'attaquant après le coup. */
  readonly invulnFrames: number;
};
