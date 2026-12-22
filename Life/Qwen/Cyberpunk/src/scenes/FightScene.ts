/**
 * Scène de combat (T-022) : orchestre deux {@link Fighter} via un
 * {@link CombatSystem}, affiche le décor ({@link Arena}), les stickmen, les
 * particules, le screen shake, le flash et le {@link HUD}.
 *
 * Phases internes : `intro` (gel de `ROUND.introFreeze` frames, entrées
 * neutres, timer figé) → `fight` (simulation + décompte du timer) →
 * `roundEnd` (gel `HUD.koFrames` frames après un K.O. / fin de temps) →
 * `matchEnd` (match terminé, retour au menu après
 * `FIGHT_SCENE.matchEndDelayFrames`).
 *
 * Décisions de conception :
 * - Caméra : simple, sans zoom. Le point visé est le milieu des deux
 *   combattants ; le décalage (lerp `FIGHT_SCENE.camLerp`, borné à
 *   `FIGHT_SCENE.camMaxOffset`) ne déplace que le fond (parallaxe fournie à
 *   `Arena.render`). Les stickmen et les particules restent en coordonnées
 *   écran : le plan de jeu est fixe, seule la profondeur bouge.
 * - Hitstop (`CombatSystem.hitstop > 0`) : timer et particules gelés,
 *   shake/flash continuent de s'animer (impression de impact).
 * - Fin de match : `onMatchEnd` est appelé exactement une fois (garde), puis
 *   la scène appelle `onBack` une fois, après `matchEndDelayFrames`. Échap
 *   (`menuBack`, P1 ou P2) appelle `onBack` une seule fois et gèle la scène.
 * - Zéro allocation par frame : entrées, état HUD, caméra et tables sont
 *   pré-alloués au constructeur et mutés sur place. Aucun accès au DOM au
 *   niveau module. `clearEdges()` n'est jamais appelé ici (rôle du `Game`).
 */
import { RESOLUTION, ROUND, TIMING, SCREEN_FX, HUD as HUD_CFG, FIGHT_SCENE, FIGHTER, PARTICLES, type Difficulty } from '../config/GameConfig';
import { AIController } from '../ai/AIController';
import { PALETTE, FIGHTER_PALETTES } from '../config/Colors';
import type { PlayerId } from '../ui/InputMap';
import type { Input } from '../core/Input';
import type { AudioManager, SfxName } from '../audio/AudioManager';
import type { Scene } from './Scene';
import type { HudState } from '../ui/HUD';
import type { HitEvent } from '../combat/CombatSystem';
import type { MoveId } from '../combat/Move';
import { MOVES } from '../combat/MoveSet';
import type { FighterState, InputState } from '../entities/Fighter';
import { Fighter, NEUTRAL_INPUT } from '../entities/Fighter';
import { CombatSystem } from '../combat/CombatSystem';
import { Stickman } from '../entities/Stickman';
import { HUD } from '../ui/HUD';
import { Arena } from './Arena';
import { ParticleSystem } from '../effects/ParticleSystem';
import { ScreenShake } from '../effects/ScreenShake';
import { Flash } from '../effects/Flash';

/** Résultat d'un match complet. */
export type MatchResult = {
  /** Gagnant du match (`null` si le dernier round s'est terminé sur une égalité de vie). */
  readonly winner: PlayerId | null;
  /** Manches gagnées [joueur 1, joueur 2]. */
  readonly wins: [number, number];
  /** Cause de la fin du dernier round. */
  readonly reason: 'ko' | 'timeout';
};

/** Options de la scène de combat. */
export type FightSceneOptions = {
  /** Gestionnaire audio (`null` ou absent = silencieux). */
  readonly audio?: AudioManager | null;
  /** Appelé exactement une fois, quand `ROUND.roundsToWin` manches sont gagnées. */
  readonly onMatchEnd?: (result: MatchResult) => void;
  /** Appelé une fois pour quitter la scène (Échap, ou fin de match après le délai). */
  readonly onBack?: () => void;
  /**
   * Niveau de difficulté de l'IA qui pilote le joueur 2 (mode solo, T-024).
   * `null` ou absent = joueur 2 piloté au clavier (mode 2 joueurs).
   */
  readonly ai?: Difficulty | null;
};

/** Phase interne de la scène. */
type Phase = 'intro' | 'fight' | 'roundEnd' | 'matchEnd';

/** Actions lues des entrées (dans l'ordre de {@link InputState}), par joueur. */
const HELD_ACTIONS: readonly (keyof InputState)[] = [
  'moveLeft', 'moveRight', 'jump', 'crouch',
  'blockHigh', 'blockLow', 'special', 'rush',
  'punchHigh', 'punchLow', 'kickHigh', 'kickLow',
];

/**
 * Table SFX d'impact par move : coup bloqué → `block`, special → `special_hit`,
 * rush → `dash`, sinon `punch_*` / `kick_*` (léger ou lourd selon les dégâts).
 * Construite une seule fois au niveau module (données pures, pas de DOM).
 */
const IMPACT_SFX: Readonly<Record<MoveId, SfxName>> = buildImpactSfx();

/**
 * Construit la table d'impact (une seule fois, au chargement du module).
 * @returns Table move → clé SFX.
 */
function buildImpactSfx(): Record<MoveId, SfxName> {
  const table = {} as Record<MoveId, SfxName>;
  const ids: readonly MoveId[] = [
    'HP1', 'HP2', 'HP3A', 'HP3B', 'LP1', 'LP2', 'LP3A', 'LP3B',
    'HK1', 'HK2', 'HK3A', 'HK3B', 'LK1', 'LK2', 'LK3A', 'LK3B', 'special', 'rush',
  ];
  for (const id of ids) {
    if (id === 'special') table[id] = 'special_hit';
    else if (id === 'rush') table[id] = 'dash';
    else table[id] = normalImpactSfx(id);
  }
  return table;
}

/**
 * Clé SFX d'un coup normal (poing `H*` ou pied `K*`, léger ou lourd selon les
 * dégâts du move : lourd si `damage >= SCREEN_FX.heavyDamageThreshold`).
 * @param id Identifiant du move.
 * @returns Clé SFX.
 */
function normalImpactSfx(id: MoveId): SfxName {
  const heavy = MOVES[id]!.damage >= SCREEN_FX.heavyDamageThreshold;
  return id.startsWith('H') ? (heavy ? 'punch_heavy' : 'punch_light') : (heavy ? 'kick_heavy' : 'kick_light');
}

/**
 * Scène de combat : implements {@link Scene}.
 */
export class FightScene implements Scene {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly input: Input;
  private readonly options: FightSceneOptions;
  /** Contrôleur de l'IA du joueur 2 (`null` en mode 2 joueurs). */
  private readonly ai: AIController | null;
  private readonly audio: AudioManager | null;

  /** Systèmes de simulation. */
  private readonly fighters: readonly [Fighter, Fighter];
  private readonly combat: CombatSystem;
  private readonly stickmen: readonly [Stickman, Stickman];
  private readonly hud: HUD;
  private readonly arena: Arena;
  private readonly particles: ParticleSystem;
  private readonly shake: ScreenShake;
  private readonly flash: Flash;

  /** Entrées des deux joueurs (objets pré-alloués, mutés sur place). */
  private readonly inputs: [InputState, InputState];
  /** État HUD fourni à `HUD.sync` (objet unique, muté sur place). */
  private readonly hudState: HudState;
  /** Manches gagnées [P1, P2]. */
  private readonly wins: [number, number] = [0, 0];

  /** Phase courante. */
  private phase: Phase = 'intro';
  /** Round courant (1..ROUND.maxRounds). */
  private round = 1;
  /** Frames restantes du gel d'intro. */
  private introFrames = 0;
  /** Frames restantes du gel de fin de round. */
  private roundEndFrames = 0;
  /** Frames restantes avant le retour au menu en fin de match. */
  private matchEndFrames = 0;
  /** Frames restantes du timer du round (60 par seconde). */
  private timerFrames = ROUND.duration * TIMING.fixedStepHz;
  /** Décalage horizontal de caméra (parallaxe du fond), px. */
  private camX = 0;
  /** Vrai dès qu'`onBack` a été appelé (Échap ou fin de match) : scène gelée. */
  private backRequested = false;
  /** Vrai dès qu'`onMatchEnd` a été appelé (garde d'unicité). */
  private matchEndFired = false;
  /** Résultat du match (dernier round terminé). */
  private result: MatchResult | null = null;

  /** État FSM du frame précédent, par combattant (détection d'entrée JUMP). */
  private readonly prevState: [FighterState, FighterState] = ['IDLE', 'IDLE'];
  /** Vrai si le combattant était au sol au frame précédent (détection d'atterrissage). */
  private readonly prevGrounded: [boolean, boolean] = [true, true];
  /** Compte de combo vu au frame précédent, par combattant (détection d'incrément). */
  private readonly prevCombo: [number, number] = [0, 0];
  /** Entrée special vue au frame précédent, par combattant (front montant). */
  private readonly prevSpecial: [boolean, boolean] = [false, false];
  /** Compteur de frames pour le throttling des trails de RUSH. */
  private trailFrame = 0;

  /**
   * @param ctx Contexte 2D du canvas.
   * @param input Entrées clavier (partagées avec le `Game`).
   * @param options Audio et callbacks (`onMatchEnd`, `onBack`).
   */
  constructor(ctx: CanvasRenderingContext2D, input: Input, options: FightSceneOptions = {}) {
    this.ctx = ctx;
    this.input = input;
    this.options = options;
    this.audio = options.audio ?? null;
    this.ai = options.ai != null ? new AIController(options.ai) : null;

    const cx = RESOLUTION.width / 2;
    this.fighters = [
      new Fighter('p1', cx - FIGHT_SCENE.startOffsetPx, 1),
      new Fighter('p2', cx + FIGHT_SCENE.startOffsetPx, -1),
    ];
    this.combat = new CombatSystem(this.fighters);
    this.stickmen = [
      new Stickman(this.fighters[0]!, FIGHTER_PALETTES[0]!),
      new Stickman(this.fighters[1]!, FIGHTER_PALETTES[1]!),
    ];
    this.hud = new HUD();
    this.arena = new Arena(ctx);
    this.particles = new ParticleSystem();
    this.shake = new ScreenShake();
    this.flash = new Flash();

    this.inputs = [neutralInputState(), neutralInputState()];
    this.hudState = {
      p1Health: FIGHTER.maxHealth,
      p2Health: FIGHTER.maxHealth,
      p1Combo: 0,
      p2Combo: 0,
      timerSeconds: ROUND.duration,
      p1Wins: 0,
      p2Wins: 0,
    };

    this.combat.onHit((e) => this.onHit(e));
    this.combat.onKO((f) => this.onKO(f));
  }

  /** Contrôleur de l'IA du joueur 2 (`null` en mode 2 joueurs). */
  get aiController(): AIController | null {
    return this.ai;
  }

  /** Combattants [P1, P2] (lecture seule ; utile à l'IA — T-024 — et aux tests). */
  get combatants(): readonly [Fighter, Fighter] {
    return this.fighters;
  }

  /** Phase interne courante (`intro` | `fight` | `roundEnd` | `matchEnd`). */
  get currentPhase(): Phase {
    return this.phase;
  }

  /** Manches gagnées [P1, P2] (lecture seule). */
  get winsScore(): readonly [number, number] {
    return this.wins;
  }

  /** Frames restantes du timer du round. */
  get timerFramesLeft(): number {
    return this.timerFrames;
  }

  /** Round courant (1..ROUND.maxRounds). */
  get currentRound(): number {
    return this.round;
  }

  /** Résultat du match (`null` tant que le match n'est pas terminé). */
  get lastResult(): MatchResult | null {
    return this.result;
  }

  /** Vrai si la scène a demandé son retour (`onBack` déjà appelé). */
  get isBackRequested(): boolean {
    return this.backRequested;
  }

  /** Remet le combat à zéro : round 1, intro gelée, timer plein, BGM de combat. */
  enter(): void {
    this.ai?.reset();
    this.phase = 'intro';
    this.introFrames = ROUND.introFreeze;
    this.roundEndFrames = 0;
    this.matchEndFrames = 0;
    this.round = 1;
    this.timerFrames = ROUND.duration * TIMING.fixedStepHz;
    this.wins[0] = 0;
    this.wins[1] = 0;
    this.camX = 0;
    this.backRequested = false;
    this.matchEndFired = false;
    this.result = null;

    this.combat.reset();
    this.hud.reset();
    this.particles.clear();
    this.resetJuiceTrackers();
    this.shake.reset();
    this.flash.reset();
    this.resetHudState();
    this.hud.sync(this.hudState);
    this.hud.notifyFight();
    this.audio?.playBgm('fight_theme');
  }

  /** Quitte la scène : arrête la musique de combat. */
  exit(): void {
    this.audio?.stopBgm();
  }

  /**
   * Simulation d'une frame : Échap → lecture des entrées → combat → timer →
   * effets → caméra → HUD → transitions de phase.
   * @param dt Pas de temps en secondes (typiquement `TIMING.fixedDt`).
   */
  update(dt: number): void {
    if (this.backRequested) return;

    // 1. Échap (P1 ou P2) : retour une seule fois, puis scène gelée.
    if (this.input.justPressed('p1', 'menuBack') || this.input.justPressed('p2', 'menuBack')) {
      this.backRequested = true;
      this.options.onBack?.();
      return;
    }

    // 2. Entrées tenues (neutres hors phase de jeu).
    const live = this.phase === 'fight';
    this.readInputs(0, live);
    this.readInputs(1, live);

    // 3. Simulation du combat (gère elle-même le hitstop).
    this.combat.step(this.inputs);
    const hitstop = this.combat.hitstop > 0;
    this.juiceFeedback();

    // 4. Timer : une frame par pas de simulation, gelé pendant le hitstop.
    if (live && !hitstop) {
      this.timerFrames -= 1;
      if (this.timerFrames <= 0) {
        this.timerFrames = 0;
        this.endRound(this.timeoutWinner(), 'timeout');
      }
    }

    // 5. Effets : shake/flash animés même en hitstop, particules gelées.
    this.shake.update();
    this.flash.update();
    if (!hitstop) this.particles.update(dt);

    // 6. Stickmen (animation) et caméra (parallaxe du fond).
    this.stickmen[0]!.update(dt);
    this.stickmen[1]!.update(dt);
    this.updateCamera();

    // 7. HUD : même objet muté sur place, puis animations.
    this.syncHudState();
    this.hud.sync(this.hudState);
    this.hud.update(dt);

    // 8. Transitions par compteurs de frames.
    if (this.phase === 'intro') {
      this.introFrames -= 1;
      if (this.introFrames <= 0) this.phase = 'fight';
    } else if (this.phase === 'roundEnd') {
      this.roundEndFrames -= 1;
      if (this.roundEndFrames <= 0) this.startNextRound();
    } else if (this.phase === 'matchEnd') {
      this.matchEndFrames -= 1;
      if (this.matchEndFrames <= 0) this.requestBack();
    }
  }

  /**
   * Rendu : plan de jeu translaté par le shake (décor en parallaxe, stickmen,
   * particules), puis flash plein écran et HUD. Aucune allocation.
   * @param _alpha Fraction du pas restant (non utilisée).
   */
  render(_alpha: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(-this.shake.getOffsetX(), -this.shake.getOffsetY());
    this.arena.render(this.camX);
    this.stickmen[0]!.render(ctx);
    this.stickmen[1]!.render(ctx);
    this.particles.render(ctx);
    ctx.restore();
    this.flash.render(ctx);
    this.hud.render(ctx);
  }

  /**
   * Lit les entrées tenues d'un joueur dans l'état pré-alloué.
   * @param index 0 = joueur 1, 1 = joueur 2.
   * @param live `true` si les entrées de jeu sont actives (phase `fight`).
   */
  private readInputs(index: number, live: boolean): void {
    const target = this.inputs[index]!;
    if (index === 1 && this.ai !== null) {
      // Mode solo : le joueur 2 est piloté par l'IA (les entrées clavier sont ignorées).
      const aiInput = this.ai.think(this.fighters[1]!, this.fighters[0]!, live);
      for (let i = 0; i < HELD_ACTIONS.length; i++) {
        const action = HELD_ACTIONS[i]!;
        target[action] = aiInput[action];
      }
      return;
    }
    const player: PlayerId = index === 0 ? 'p1' : 'p2';
    for (let i = 0; i < HELD_ACTIONS.length; i++) {
      const action = HELD_ACTIONS[i]!;
      target[action] = live && this.input.isHeld(player, action);
    }
  }

  /** Caméra : lerping vers le milieu des combattants, borné. */
  private updateCamera(): void {
    const [a, b] = this.fighters;
    const target = (a.x + b.x) / 2 - RESOLUTION.width / 2;
    const clamped = Math.max(-FIGHT_SCENE.camMaxOffset, Math.min(FIGHT_SCENE.camMaxOffset, target));
    this.camX += (clamped - this.camX) * FIGHT_SCENE.camLerp;
  }

  /** Recalcule l'état HUD (objet unique, muté sur place). */
  private syncHudState(): void {
    const s = this.hudState;
    s.p1Health = this.fighters[0]!.health;
    s.p2Health = this.fighters[1]!.health;
    s.p1Combo = this.combat.comboCountOf(this.fighters[0]!);
    s.p2Combo = this.combat.comboCountOf(this.fighters[1]!);
    s.timerSeconds = Math.ceil(this.timerFrames / TIMING.fixedStepHz);
    s.p1Wins = this.wins[0];
    s.p2Wins = this.wins[1];
  }

  /** Remet l'état HUD à sa valeur initiale (même objet). */
  private resetHudState(): void {
    const s = this.hudState;
    s.p1Health = FIGHTER.maxHealth;
    s.p2Health = FIGHTER.maxHealth;
    s.p1Combo = 0;
    s.p2Combo = 0;
    s.timerSeconds = ROUND.duration;
    s.p1Wins = 0;
    s.p2Wins = 0;
  }

  /**
   * Juice de feedback (T-026) : SFX `jump` à l'entrée en l'air, `land` +
   * poussière à l'atterrissage, `combo_tick` à chaque incrément de combo,
   * `special_cast` sur front montant de l'input special, et trail de
   * particules pendant un RUSH (throttlé par `PARTICLES.trailSpawnEvery`).
   * Aucune allocation : tout passe par les traceurs pré-alloués.
   */
  private juiceFeedback(): void {
    for (let i = 0; i < 2; i++) {
      const f = this.fighters[i]!;
      const state = f.state;

      const prevCombo = this.prevCombo[i]!;
      const prevSpecial = this.prevSpecial[i]!;
      const wasGrounded = this.prevGrounded[i]!;
      const prevState = this.prevState[i]!;

      // Saut : entrée dans l'état JUMP.
      if (state === 'JUMP' && prevState !== 'JUMP') this.audio?.playSfx('jump');

      // Atterrissage : transition au sol false → true.
      if (!wasGrounded && f.grounded) {
        this.audio?.playSfx('land');
        this.particles.spawnDust(f.x, f.y, FIGHTER_PALETTES[i]!.accent, undefined);
      }

      // Combo : incrément → tick sonore.
      const combo = this.combat.comboCountOf(f);
      if (combo > prevCombo) this.audio?.playSfx('combo_tick');
      this.prevCombo[i] = combo;

      // Special : front montant de l'input → cri du coup.
      const special = this.inputs[i]!.special;
      if (special && !prevSpecial) this.audio?.playSfx('special_cast');
      this.prevSpecial[i] = special;

      // RUSH : trail de particules throttlé (pool fixe, recyclage interne).
      if (state === 'RUSH' && this.trailFrame % PARTICLES.trailSpawnEvery === 0) {
        this.particles.spawnTrail(f.x, f.y - 40, FIGHTER_PALETTES[i]!.accent);
      }

      this.prevState[i] = state;
      this.prevGrounded[i] = f.grounded;
    }
    this.trailFrame = (this.trailFrame + 1) % 1024;
  }

  /** Remet les traceurs de juice à zéro (nouveau round / entrée en scène). */
  private resetJuiceTrackers(): void {
    this.prevState[0] = 'IDLE';
    this.prevState[1] = 'IDLE';
    this.prevGrounded[0] = true;
    this.prevGrounded[1] = true;
    this.prevCombo[0] = 0;
    this.prevCombo[1] = 0;
    this.prevSpecial[0] = false;
    this.prevSpecial[1] = false;
    this.trailFrame = 0;
  }

  /**
   * Impact porté : SFX selon le coup, étincelles + texte de dégât, shake,
   * flash blanc sur coup lourd.
   * @param e Événement d'impact.
   */
  private onHit(e: HitEvent): void {
    const sfx: SfxName = e.blocked ? 'block' : IMPACT_SFX[e.move.id];
    this.audio?.playSfx(sfx);

    const victim = e.victim;
    const heavy = !e.blocked && e.damage >= SCREEN_FX.heavyDamageThreshold;
    const color = e.blocked ? PALETTE.cyan : heavy ? PALETTE.white : PALETTE.damageRed;
    this.particles.spawnSparks(victim.x, victim.y - 40, color);
    this.particles.spawnText(victim.x, victim.y - 120, e.blocked ? 'GARDE' : String(e.damage), color);

    this.shake.trigger(heavy ? SCREEN_FX.shakeMaxPx : SCREEN_FX.shakeMinPx);
    if (heavy) this.flash.trigger(PALETTE.white, SCREEN_FX.flashHeavyFrames);
    else this.flash.trigger(PALETTE.damageRed, SCREEN_FX.flashDamageFrames);
  }

  /**
   * K.O. d'un combattant : victoire adverse, pips, message, effets ; fin du
   * match si le seuil de manches est atteint, sinon round suivant.
   * @param loser Combattant assommé.
   */
  private onKO(loser: Fighter): void {
    if (this.phase !== 'fight') return;
    const winnerIndex: 0 | 1 = loser.playerId === 'p1' ? 1 : 0;
    this.endRound(winnerIndex === 0 ? 'p1' : 'p2', 'ko');
  }

  /**
   * Clôture le round courant : gagne le vainqueur, met à jour les pips et
   * déclenche les effets, puis passe en `roundEnd` ou `matchEnd`.
   * @param winner Gagnant (`null` = égalité, aucune manche gagnée).
   * @param reason Cause ('ko' ou 'timeout').
   */
  private endRound(winner: PlayerId | null, reason: 'ko' | 'timeout'): void {
    if (winner !== null) {
      const index: 0 | 1 = winner === 'p1' ? 0 : 1;
      this.wins[index] += 1;
      this.hud.notifyKo();
      const winnerFighter = this.fighters[index]!;
      if (winnerFighter.health >= FIGHTER.maxHealth) this.hud.notifyPerfect();
      this.audio?.playSfx('ko');
      this.shake.trigger(SCREEN_FX.shakeMaxPx);
      this.flash.trigger(PALETTE.white, SCREEN_FX.flashHeavyFrames);
      const loser = this.fighters[index === 0 ? 1 : 0]!;
      this.particles.spawnSparks(loser.x, loser.y - 60, PALETTE.magenta, undefined);
      this.particles.spawnRing(loser.x, loser.y - 60, PALETTE.yellow);
    }
    this.result = { winner, wins: [this.wins[0], this.wins[1]], reason };

    if (winner !== null && (this.wins[0] >= ROUND.roundsToWin || this.wins[1] >= ROUND.roundsToWin)) {
      this.phase = 'matchEnd';
      this.matchEndFrames = FIGHT_SCENE.matchEndDelayFrames;
      if (!this.matchEndFired) {
        this.matchEndFired = true;
        this.options.onMatchEnd?.(this.result);
      }
    } else {
      this.phase = 'roundEnd';
      this.roundEndFrames = HUD_CFG.koFrames;
    }
    this.syncHudState();
  }

  /** Enchaîne le round suivant : remise à zéro complète, intro gelée. */
  private startNextRound(): void {
    this.ai?.reset();
    this.round = Math.min(this.round + 1, ROUND.maxRounds);
    this.combat.reset();
    this.hud.reset();
    this.particles.clear();
    this.resetJuiceTrackers();
    this.timerFrames = ROUND.duration * TIMING.fixedStepHz;
    this.resetHudState();
    this.hud.sync(this.hudState);
    this.hud.notifyFight();
    this.phase = 'intro';
    this.introFrames = ROUND.introFreeze;
  }

  /** Demande le retour (une seule fois) : fin de match atteinte. */
  private requestBack(): void {
    if (this.backRequested) return;
    this.backRequested = true;
    this.options.onBack?.();
  }

  /** Gagnant du round expiré : vie la plus haute, `null` en cas d'égalité. */
  private timeoutWinner(): PlayerId | null {
    const [a, b] = this.fighters;
    if (a.health === b.health) return null;
    return a.health > b.health ? 'p1' : 'p2';
  }
}

/**
 * Crée un état d'entrée neutre (objet mutable, pré-alloué).
 * @returns Nouvel `InputState` à toutes les entrées à `false`.
 */
function neutralInputState(): InputState {
  return { ...NEUTRAL_INPUT };
}