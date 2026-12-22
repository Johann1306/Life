/**
 * Contrôleur de l'adversaire IA (T-024, mode solo).
 *
 * Contrat :
 * - DOM-free, aucune dépendance d'exécution, RNG seedé uniquement
 *   (`createSeededRng`, mulberry32) : à graine égale, deux contrôleurs
 *   produisent des trajectoires identiques.
 * - `think()` ne fait aucune allocation par frame : il réécrit un
 *   `InputState` pré-alloué et le retourne.
 * - Toutes les directions sont absolues (`Math.sign(opponent.x - self.x)`),
 *   jamais dérivées du facing.
 * - Les probabilités et distances viennent de `AI_PROFILES` (GameConfig).
 */
import {
  AI,
  AI_PROFILES,
  HITBOX,
  PHYSICS,
  RESOLUTION,
  type AiProfile,
  type Difficulty,
} from '../config/GameConfig';
import { NEUTRAL_INPUT, type Fighter, type FighterState, type InputState } from '../entities/Fighter';

/** Comportement courant de l'IA (exposé pour les tests et le debug). */
export type AiBehavior = 'idle' | 'approach' | 'retreat' | 'attack' | 'block' | 'evade';

/** Boutons de coup que l'IA peut presser. */
type AttackButton = 'punchHigh' | 'punchLow' | 'kickHigh' | 'kickLow';

const ATTACK_BUTTONS: readonly AttackButton[] = ['punchHigh', 'punchLow', 'kickHigh', 'kickLow'];

/** États de l'adversaire qui déclenchent le temps de réaction. */
const REACTIVE_STATES: readonly FighterState[] = ['ATTACK', 'HITSTUN', 'JUMP', 'KO'];

/**
 * RNG déterministe (mulberry32). Retourne un tirage dans [0, 1).
 * @param seed Graine 32 bits.
 */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pilote le combattant 2 en mode solo. Un seul `InputState` est alloué
 * (au construct) et réécrit à chaque appel de `think`.
 */
export class AIController {
  readonly difficulty: Difficulty;
  private readonly profile: AiProfile;
  private readonly rng: () => number;
  /** Sortie pré-allouée, réécrite à chaque frame. */
  private readonly out: InputState = { ...NEUTRAL_INPUT };

  private current: AiBehavior = 'idle';
  /** Timer de réaction (frames) ; > 0 = on conserve le comportement courant. */
  private reactionTimer = 0;
  /** Dernier état "réactif" de l'adversaire échantillonné. */
  private lastOppState: FighterState | '' = '';
  /** Frames restantes d'un comportement engagé (bloc, recul). */
  private holdTimer = 0;
  /** Niveau de garde du comportement `block`. */
  private blockHigh = true;
  /** Pressions de coup restantes dans le plan d'attaque courant. */
  private comboPresses = 0;
  /** Index (0-based) de la prochaine pression du plan (0 = première pression). */
  private comboIndex = 0;
  /** Frames de relâchement avant la prochaine pression. */
  private comboGap = 0;
  /** Bouton de la prochaine pression. */
  private comboButton: AttackButton = 'punchHigh';
  /** Impulsions 1 frame (rising edge) en attente d'émission. */
  private pendingJump = false;
  private pendingRush = false;
  private pendingSpecial = false;

  /**
   * @param difficulty Niveau de difficulté (profil de probabilités).
   * @param rng RNG optionnel (défaut : graine du profil, déterministe).
   */
  constructor(difficulty: Difficulty, rng: () => number = createSeededRng(AI_PROFILES[difficulty].seed)) {
    this.difficulty = difficulty;
    this.profile = AI_PROFILES[difficulty];
    this.rng = rng;
  }

  /** Comportement courant. */
  get behavior(): AiBehavior {
    return this.current;
  }

  /** Remet l'IA à zéro (nouveau round / nouveau match). */
  reset(): void {
    this.current = 'idle';
    this.reactionTimer = 0;
    this.lastOppState = '';
    this.holdTimer = 0;
    this.blockHigh = true;
    this.comboPresses = 0;
    this.comboIndex = 0;
    this.comboGap = 0;
    this.comboButton = 'punchHigh';
    this.pendingJump = false;
    this.pendingRush = false;
    this.pendingSpecial = false;
    this.writeNeutral();
  }

  /**
   * Réécrit et retourne l'`InputState` du combattant IA pour cette frame.
   * @param self Combattant piloté.
   * @param opponent Combattant adverse.
   * @param live `false` pendant l'intro / la fin de round (sortie neutre).
   */
  think(self: Fighter, opponent: Fighter, live: boolean): InputState {
    this.pendingJump = false;
    this.pendingRush = false;
    this.pendingSpecial = false;

    if (!live || opponent.state === 'KO' || self.state === 'KO') {
      this.current = 'idle';
      this.holdTimer = 0;
      this.comboPresses = 0;
      this.comboGap = 0;
      this.reactionTimer = 0;
      this.lastOppState = '';
      return this.writeNeutral();
    }

    this.tickReaction(opponent.state);
    if (this.reactionTimer > 0) {
      this.reactionTimer -= 1;
    } else {
      this.decide(self, opponent);
    }
    return this.writeOutput(self, opponent);
  }

  // ------------------------------------------------------------------
  // Décision
  // ------------------------------------------------------------------

  /** Réinitialise le temps de réaction quand l'état de l'adversaire change. */
  private tickReaction(state: FighterState): void {
    if (!REACTIVE_STATES.includes(state) || state === this.lastOppState) return;
    this.lastOppState = state;
    const p = this.profile;
    // Jitter : reactionFrames + floor(rng * (floor(reactionFrames / 2) + 1))
    // frames d'attente, soit [reactionFrames, reactionFrames + floor(reactionFrames/2)].
    this.reactionTimer = p.reactionFrames + Math.floor(this.rng() * (Math.floor(p.reactionFrames / 2) + 1));
  }

  /** Choisit le comportement courant (timer de réaction expiré). */
  private decide(self: Fighter, opponent: Fighter): void {
    const p = this.profile;
    const dist = Math.abs(opponent.x - self.x);
    const toward = opponent.x === self.x ? 1 : Math.sign(opponent.x - self.x);
    const inRange = dist <= HITBOX.heavyReach;
    const cornered = this.isCornered(self, toward);

    // Comportements engagés (bloc, recul) tenus pendant holdFrames.
    if (this.holdTimer > 0) {
      this.holdTimer -= 1;
      if (this.current === 'block' && !opponent.blocking && opponent.state !== 'ATTACK') {
        this.holdTimer = 0;
      }
      return;
    }

    // 1) Adversaire en attaque à portée : bloc (ou recul) selon la difficulté.
    if (opponent.state === 'ATTACK' && inRange) {
      const roll = this.rng();
      if (roll < p.blockChance) {
        this.enter('block');
        this.blockHigh = this.rng() >= AI.lowGuardChance;
        this.holdTimer = p.holdFrames;
        return;
      }
      if (roll < p.blockChance + p.retreatChance && !cornered) {
        this.enter('retreat');
        this.holdTimer = p.holdFrames;
        return;
      }
    }

    // 2) Sous stun : aucune action possible, on relâche tout.
    if (self.state === 'HITSTUN' || self.state === 'BLOCKSTUN') {
      this.enter('idle');
      this.comboPresses = 0;
      this.comboGap = 0;
      return;
    }

    // 3) Portée + actionable : plan d'attaque.
    if (inRange && self.isActionable && this.rng() < p.attackChance) {
      this.startAttackPlan(opponent);
      return;
    }

    // 4) Espacement (hystérésis : on ne bouge que hors de la zone morte).
    if (dist > p.maxSpacingPx) {
      this.enter('approach');
      if (this.rng() < p.rushChance && self.isActionable) this.pendingRush = true;
      return;
    }
    if (dist < p.minSpacingPx) {
      if (cornered) {
        // Coincé : autant attaquer (ou au moins ne pas se coller).
        if (self.isActionable && this.rng() < p.attackChance) {
          this.startAttackPlan(opponent);
          return;
        }
        this.enter('idle');
        this.comboPresses = 0;
        this.comboGap = 0;
        return;
      }
      this.enter('retreat');
      this.holdTimer = p.holdFrames;
      return;
    }

    // 5) Zone morte : rares actions d'initiative.
    this.enter('idle');
    this.comboPresses = 0;
    this.comboGap = 0;
    if (!self.isActionable) return;
    // Spontanée : possible à portée, y compris avant la fermeture de distance.
    if (inRange && this.rng() < p.specialChance) this.pendingSpecial = true;
    if (this.rng() < p.jumpChance) this.pendingJump = true;
    // Hors de portée de coup : l'IA referme la distance pour pouvoir frapper.
    if (dist > HITBOX.heavyReach && this.rng() < p.attackChance) {
      this.enter('approach');
      if (this.rng() < p.rushChance) this.pendingRush = true;
    }
  }

  /** `true` si l'IA ne peut pas reculer sans toucher le mur. */
  private isCornered(self: Fighter, toward: number): boolean {
    const margin = AI.cornerMarginPx;
    const left = self.x <= PHYSICS.wallMargin + margin;
    const right = self.x >= RESOLUTION.width - PHYSICS.wallMargin - margin;
    return (toward > 0 && left) || (toward < 0 && right);
  }

  /** Bascule de comportement (relâche les engagements liés). */
  private enter(behavior: AiBehavior): void {
    if (this.current !== behavior) {
      this.current = behavior;
      if (behavior !== 'attack') {
        this.comboPresses = 0;
        this.comboGap = 0;
      }
    }
  }

  /** Démarre un plan de 1 à `AI.maxComboLinks` pressions. */
  private startAttackPlan(opponent: Fighter): void {
    let presses = 1;
    while (presses < AI.maxComboLinks && this.rng() < this.profile.comboChance) presses += 1;
    this.current = 'attack';
    this.holdTimer = 0;
    this.comboPresses = presses;
    this.comboIndex = 0;
    this.comboGap = 0;
    this.comboButton = this.pickButton(opponent);
  }

  /** Choisit le bouton du prochain coup (basses privilégiées si l'adversaire est accroupi). */
  private pickButton(opponent: Fighter): AttackButton {
    if (opponent.state === 'CROUCH' && this.rng() < AI.crouchLowBias) {
      return this.rng() < 0.5 ? 'punchLow' : 'kickLow';
    }
    return this.pickRandomButton();
  }

  // ------------------------------------------------------------------
  // Émission
  // ------------------------------------------------------------------

  /** Remplit la sortie selon le comportement courant. */
  private writeOutput(self: Fighter, opponent: Fighter): InputState {
    const out = this.out;
    out.moveLeft = false;
    out.moveRight = false;
    out.jump = false;
    out.crouch = false;
    out.blockHigh = false;
    out.blockLow = false;
    out.special = false;
    out.rush = false;
    out.punchHigh = false;
    out.punchLow = false;
    out.kickHigh = false;
    out.kickLow = false;

    const toward = opponent.x === self.x ? 1 : Math.sign(opponent.x - self.x);
    const dist = Math.abs(opponent.x - self.x);

    switch (this.current) {
      case 'approach':
        if (toward > 0) out.moveRight = true;
        else out.moveLeft = true;
        break;
      case 'retreat':
      case 'evade':
        if (toward > 0) out.moveLeft = true;
        else out.moveRight = true;
        break;
      case 'attack':
        // Avance pendant la récupération (variante "forward" du cancel).
        if (toward > 0) out.moveRight = true;
        else out.moveLeft = true;
        this.writeAttackButton(self, dist);
        break;
      case 'block':
        // La garde n'existe qu'au sol : aucune entrée de bloc en l'air.
        if (self.grounded) {
          if (this.blockHigh) out.blockHigh = true;
          else out.blockLow = true;
        }
        break;
      case 'idle':
        break;
    }

    // Impulsions 1 frame (rising edge pour Fighter.applyInput).
    out.jump = this.pendingJump;
    out.rush = this.pendingRush;
    out.special = this.pendingSpecial;
    return out;
  }

  /** Émet la pression de coup courante (1 frame), puis relâche `releaseGapFrames`. */
  private writeAttackButton(self: Fighter, dist: number): void {
    const out = this.out;
    const inRange = dist <= HITBOX.heavyReach;
    if (this.comboPresses <= 0 || !inRange || self.state === 'HITSTUN') {
      this.current = 'idle';
      this.comboPresses = 0;
      this.comboGap = 0;
      return;
    }
    if (this.comboGap > 0) {
      this.comboGap -= 1;
      return;
    }
    // La première pression part d'un état libre ; les suivantes chainent dans
    // la fenêtre de cancel (état ATTACK uniquement).
    const canPress = this.comboIndex === 0
      ? self.isActionable
      : self.state === 'ATTACK';
    if (!canPress) return;

    switch (this.comboButton) {
      case 'punchHigh': out.punchHigh = true; break;
      case 'punchLow': out.punchLow = true; break;
      case 'kickHigh': out.kickHigh = true; break;
      case 'kickLow': out.kickLow = true; break;
    }
    this.comboPresses -= 1;
    this.comboIndex += 1;
    this.comboGap = AI.releaseGapFrames;
    this.comboButton = this.pickRandomButton();
  }

  /** Bouton tiré au hasard parmi les quatre coups. */
  private pickRandomButton(): AttackButton {
    return ATTACK_BUTTONS[Math.floor(this.rng() * ATTACK_BUTTONS.length)] as AttackButton;
  }

  /** Sortie neutre (tout à false) sur l'`InputState` pré-alloué. */
  private writeNeutral(): InputState {
    const out = this.out;
    out.moveLeft = false;
    out.moveRight = false;
    out.jump = false;
    out.crouch = false;
    out.blockHigh = false;
    out.blockLow = false;
    out.special = false;
    out.rush = false;
    out.punchHigh = false;
    out.punchLow = false;
    out.kickHigh = false;
    out.kickLow = false;
    return out;
  }
}