/**
 * Table des 18 moves (T-012). Données seules : aucun DOM, importable sous Node.
 * Chaque move est composé depuis `MOVE_DEFS` (src/config/GameConfig.ts) ;
 * aucune constante magique ici. Tous les objets exportés sont figés
 * (`Object.freeze` profond) : tout consommateur doit les traiter en lecture seule.
 */
import {
  COMBO,
  FIGHTER,
  HITBOX,
  MOVE_CLIP_NAMES,
  MOVE_DEFS,
  STATE_TIMING,
  type MoveClipKey,
  type MoveFamily,
} from '../config/GameConfig';
import type { Move, MoveId, MoveLevel } from './Move';

/** Surcharges possibles d'un move (l'id reste imposé par la table). */
export type MoveOverrides = Partial<Omit<Move, 'id'>>;

/** Description interne d'une entrée de table : famille + clip + niveau + nom. */
type MoveEntry = {
  readonly family: MoveFamily;
  readonly clip: MoveClipKey;
  readonly level: MoveLevel;
  readonly name: string;
};

/** Table de composition : 16 coups normaux + special + rush. */
const MOVE_TABLE: Readonly<Record<MoveId, MoveEntry>> = {
  HP1: { family: 'heavy', clip: 'punchHigh', level: 'high', name: 'Heavy Punch 1' },
  HP2: { family: 'heavy', clip: 'punchHigh', level: 'high', name: 'Heavy Punch 2' },
  HP3A: { family: 'heavy', clip: 'punchHigh', level: 'high', name: 'Heavy Punch 3 (launcher)' },
  HP3B: { family: 'heavy', clip: 'punchHigh', level: 'high', name: 'Heavy Punch 3 (ground)' },
  LP1: { family: 'light', clip: 'punchLow', level: 'low', name: 'Light Punch 1' },
  LP2: { family: 'light', clip: 'punchLow', level: 'low', name: 'Light Punch 2' },
  LP3A: { family: 'light', clip: 'punchLow', level: 'low', name: 'Light Punch 3 (launcher)' },
  LP3B: { family: 'light', clip: 'punchLow', level: 'low', name: 'Light Punch 3 (ground)' },
  HK1: { family: 'heavy', clip: 'kickHigh', level: 'high', name: 'Heavy Kick 1' },
  HK2: { family: 'heavy', clip: 'kickHigh', level: 'high', name: 'Heavy Kick 2' },
  HK3A: { family: 'heavy', clip: 'kickHigh', level: 'high', name: 'Heavy Kick 3 (launcher)' },
  HK3B: { family: 'heavy', clip: 'kickHigh', level: 'high', name: 'Heavy Kick 3 (ground)' },
  LK1: { family: 'light', clip: 'kickLow', level: 'low', name: 'Light Kick 1' },
  LK2: { family: 'light', clip: 'kickLow', level: 'low', name: 'Light Kick 2' },
  LK3A: { family: 'light', clip: 'kickLow', level: 'low', name: 'Light Kick 3 (launcher)' },
  LK3B: { family: 'light', clip: 'kickLow', level: 'low', name: 'Light Kick 3 (ground)' },
  special: { family: 'special', clip: 'special', level: 'high', name: 'Special' },
  rush: { family: 'rush', clip: 'rush', level: 'low', name: 'Rush' },
};

/**
 * Table de chaînes : x1 → [x2], x2 → [x3A, x3B] pour HP/LP/HK/LK ;
 * les variantes 3, special et rush ne chainent dans rien.
 */
const CHAIN_TABLE: Readonly<Record<MoveId, readonly MoveId[]>> = {
  HP1: ['HP2'], HP2: ['HP3A', 'HP3B'], HP3A: [], HP3B: [],
  LP1: ['LP2'], LP2: ['LP3A', 'LP3B'], LP3A: [], LP3B: [],
  HK1: ['HK2'], HK2: ['HK3A', 'HK3B'], HK3A: [], HK3B: [],
  LK1: ['LK2'], LK2: ['LK3A', 'LK3B'], LK3A: [], LK3B: [],
  special: [], rush: [],
};

/**
 * Hitbox d'un coup, formule unique (T-012) : origine aux pieds du fighter,
 * x = corps/2 (bord proche, vers l'avant), y = -hauteur du corps (high) ou
 * -hauteur d'attaque (low), largeur = portée de la famille, hauteur =
 * `HITBOX.attackHeight`. T-013 miroite x selon le facing.
 * @param level Niveau de l'attaque.
 * @param reach Portée horizontale px.
 * @returns Hitbox figée.
 */
const hitboxFor = (level: MoveLevel, reach: number) =>
  Object.freeze({
    x: HITBOX.bodyWidth / 2,
    // 'high' : bande étendue au-dessus du corps (couvre tête + torse) ; 'low' : bande basse (jambes).
    y: level === 'high' ? -(HITBOX.bodyHeight + HITBOX.highBandHeadroom) : -HITBOX.attackHeight,
    w: reach,
    h: level === 'high' ? HITBOX.bodyHeight + HITBOX.highBandHeadroom - HITBOX.attackHeight : HITBOX.attackHeight,
  });

/**
 * Construit un move figé pour une famille, avec surcharges éventuelles.
 * @param family Famille du coup.
 * @param id Identifiant du move.
 * @param overrides Surcharges partielles (hitbox, cancelInto, launcher...).
 * @returns Move profondément figé.
 */
export const makeMove = (id: MoveId, family: MoveFamily, overrides: MoveOverrides = {}): Move => {
  const entry = MOVE_TABLE[id];
  const def = MOVE_DEFS[family];
  const base: Move = {
    id,
    name: entry.name,
    startup: def.timing.startup,
    active: def.timing.active,
    recovery: def.timing.recovery,
    damage: def.damage,
    chip: def.damage * FIGHTER.chipMultiplier,
    hitbox: hitboxFor(entry.level, def.reach),
    hitstun: def.hitstun,
    blockstun: STATE_TIMING.blockstunBase * STATE_TIMING.blockstunMultiplier,
    hitstop: def.hitstop,
    knockback: Object.freeze({ x: def.knockback.x, y: def.knockback.y }),
    cancelInto: CHAIN_TABLE[id],
    animation: MOVE_CLIP_NAMES[entry.clip],
    sfx: def.sfx,
    level: entry.level,
    launcher: id.endsWith('3A'),
    selfDamage: def.selfDamage,
    invulnFrames: def.invulnFrames,
  };
  return deepFreeze({ ...base, ...overrides });
};

/** Figé en profondeur (récursif, objets plats uniquement). */
const deepFreeze = <T>(value: T): T => {
  if (value !== null && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
};

/**
 * Table complète des 18 moves, figée.
 * `MOVES[id]` est garanti pour tout `MoveId`.
 */
export const MOVES: Readonly<Record<MoveId, Move>> = deepFreeze(
  Object.fromEntries(
    (Object.keys(MOVE_TABLE) as MoveId[]).map((id) => [id, makeMove(id, MOVE_TABLE[id].family)] as const),
  ) as Record<MoveId, Move>,
);
/** Ordre stable des identifiants de moves (table, puis special, puis rush). */
export const MOVE_IDS: readonly MoveId[] = Object.freeze(
  Object.keys(MOVE_TABLE) as MoveId[],
) as readonly MoveId[];

/**
 * Récupère la définition figée d'un move.
 * @param id Identifiant du move.
 * @returns Move figé (toujours défini pour tout `MoveId`).
 */
export const getMove = (id: MoveId): Move => MOVES[id];

/**
 * Indique si `to` est chaînable immédiatement après `from` (cancel window).
 * @param from Move en cours.
 * @param to Move candidat.
 * @returns true si `to` figure dans `cancelInto` de `from`.
 */
export const isChainable = (from: MoveId, to: MoveId): boolean =>
  MOVES[from].cancelInto.includes(to);

/** Variante d'un finisher de combo 3 (T-015) : `'A'` = launcher (table), `'B'` = au sol (dérivé). */
export type ComboVariant = 'A' | 'B';

/**
 * Finishers B dérivés (T-015) : pour chaque couple x3A/x3B de la table, le
 * move `x3B` est reconstruit via {@link makeMove} avec `hitstun =
 * COMBO.groundHitstun` et knockback nul (la victime reste au sol). Table
 * mémorisée au chargement du module, figée en profondeur.
 */
const FINISHER_B: Readonly<Partial<Record<MoveId, Move>>> = deepFreeze(
  Object.fromEntries(
    MOVE_IDS.filter((id) => id.endsWith('3A')).map((id) => {
      const bId = `${id.slice(0, -1)}B` as MoveId;
      return [
        id,
        makeMove(bId, MOVE_TABLE[id].family, {
          hitstun: COMBO.groundHitstun,
          knockback: Object.freeze({ x: 0, y: 0 }),
        }),
      ] as const;
    }),
  ) as Record<MoveId, Move>,
);

/**
 * Finisher de combo d'un coup 3 (T-015). `MOVES` n'est jamais muté : la
 * variante B est un move dérivé mémorisé ({@link FINISHER_B}).
 * @param id identifiant du coup 3 (ex. `'HP3A'`).
 * @param variant `'A'` → launcher de la table (`MOVES[id]`) ; `'B'` → variante
 *   au sol (hitstun `COMBO.groundHitstun`, knockback nul). Tout autre id
 *   renvoie `MOVES[id]`.
 * @returns Move figé.
 */
export const getComboFinisher = (id: MoveId, variant: ComboVariant): Move =>
  variant === 'B' ? (FINISHER_B[id] ?? MOVES[id]) : MOVES[id];
