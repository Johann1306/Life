/**
 * HUD de combat (T-020) : barres de vie avec traîne de dégâts (ghost),
 * compteur de combo, timer central, pips best-of-3 et messages
 * FIGHT! / K.O. / PERFECT.
 *
 * Contrat global :
 * - aucun `ctx` stocké ni DOM au niveau module ; le contexte est passé à `render` ;
 * - état interne pré-alloué au constructeur, aucune allocation par frame ;
 * - aucun littéral couleur : tout vient de `Colors.ts` ;
 * - tous les tunables viennent de `GameConfig.HUD`.
 */
import { HUD as HUD_CFG, RESOLUTION, FIGHTER, ROUND, RENDER } from '../config/GameConfig';
import { PALETTE, FIGHTER_PALETTES } from '../config/Colors';
import type { FighterPalette } from '../config/Colors';
import { clamp, approach, easeOutBack } from '../core/Math';
import { drawNeonLine, drawNeonText } from '../effects/NeonGlow';
import type { NeonStyle } from '../effects/NeonGlow';

/** Côté d'un combattant : 0 = joueur 1 (gauche), 1 = joueur 2 (droite). */
type Side = 0 | 1;

/** État instantané du HUD, fourni par l'appelant à chaque frame. */
export type HudState = {
  /** Points de vie du joueur 1. */
  p1Health: number;
  /** Points de vie du joueur 2. */
  p2Health: number;
  /** Compteur de combo courant du joueur 1. */
  p1Combo: number;
  /** Compteur de combo courant du joueur 2. */
  p2Combo: number;
  /** Temps restant du round en secondes. */
  timerSeconds: number;
  /** Manches gagnées par le joueur 1. */
  p1Wins: number;
  /** Manches gagnées par le joueur 2. */
  p2Wins: number;
};

/** Clé d'un message central. */
type MsgKey = 'FIGHT!' | 'K.O.' | 'PERFECT';

/** Couleur (halo, core) d'un message central. */
const MSG_COLORS: Record<MsgKey, NeonStyle> = {
  'FIGHT!': { glow: PALETTE.yellow, core: PALETTE.titlePink },
  'K.O.': { glow: PALETTE.damageRed, core: PALETTE.white },
  'PERFECT': { glow: PALETTE.cyan, core: PALETTE.white },
};

/** État d'une barre de vie (pré-alloué). */
type BarState = {
  /** Valeur affichée par le remplissage plein (vie courante). */
  shown: number;
  /** Valeur de la traîne de dégâts. */
  ghost: number;
  /** Frames d'attente avant refermeture du ghost. */
  delayFrames: number;
  /** Frames restantes de flash blanc. */
  flashFrames: number;
  /** Dernière valeur vue à `sync` (détection de changement). */
  prev: number;
};

/** État du compteur de combo d'un joueur (pré-alloué). */
type ComboState = {
  /** Nombre de coups affichés. */
  count: number;
  /** Frames restantes du scale pop. */
  appearFrames: number;
  /** Frames restantes du fondu. */
  fadeFrames: number;
};

/**
 * Palette du côté `side` : garde `noUncheckedIndexedAccess` via un tuple typé.
 * @param side 0 = joueur 1, 1 = joueur 2.
 * @returns Palette du combattant correspondant.
 */
function paletteOf(side: Side): FighterPalette {
  return FIGHTER_PALETTES[side] ?? FIGHTER_PALETTES[0]!;
}

/**
 * HUD de combat : barres de vie miroir (P1 ancrée à gauche, P2 ancrée à droite),
 * traîne de dégâts, flash blanc, combo pop/fade, timer, pips et messages.
 */
export class HUD {
  private readonly bars: [BarState, BarState];
  private readonly combos: [ComboState, ComboState];
  private readonly styles: [NeonStyle, NeonStyle];
  /** Styles de texte du combo (pré-alloués, aucune allocation par frame). */
  private readonly comboStyles: [NeonStyle, NeonStyle];
  /** Style néon des pips non gagnés (pré-alloué). */
  private readonly pipStyle: NeonStyle;
  private timerSeconds: number = ROUND.duration;
  private readonly wins: [number, number] = [0, 0];
  private msgText = '';
  private msgStyle: NeonStyle = MSG_COLORS['FIGHT!'];
  private msgFramesLeft = 0;
  private msgTotalFrames = 1;
  /** Dégradés de remplissage (créés au premier render, résolution fixe). */
  private gradFill: [CanvasGradient, CanvasGradient] | null = null;
  private gradFlash: [CanvasGradient, CanvasGradient] | null = null;

  /** Construit le HUD : alloue tout l'état interne, sans toucher au DOM. */
  constructor() {
    this.bars = [
      { shown: FIGHTER.maxHealth, ghost: FIGHTER.maxHealth, delayFrames: 0, flashFrames: 0, prev: FIGHTER.maxHealth },
      { shown: FIGHTER.maxHealth, ghost: FIGHTER.maxHealth, delayFrames: 0, flashFrames: 0, prev: FIGHTER.maxHealth },
    ];
    this.combos = [
      { count: 0, appearFrames: 0, fadeFrames: 0 },
      { count: 0, appearFrames: 0, fadeFrames: 0 },
    ];
    this.styles = [
      { glow: paletteOf(0).glow, core: paletteOf(0).core },
      { glow: paletteOf(1).glow, core: paletteOf(1).core },
    ];
    this.comboStyles = [
      { glow: paletteOf(0).accent, core: PALETTE.white, font: RENDER.uiFont, align: 'left' },
      { glow: paletteOf(1).accent, core: PALETTE.white, font: RENDER.uiFont, align: 'right' },
    ];
    this.pipStyle = { glow: paletteOf(0).glow, core: paletteOf(0).core };
  }

  /**
   * Pousse l'état du jeu dans le HUD et déclenche les animations de changement
   * (traîne de dégâts + flash sur baisse de vie, snap sur hausse, pop/fade de combo).
   * @param state État instantané fourni par l'appelant (objet réutilisable).
   * @returns void.
   */
  sync(state: HudState): void {
    this.syncBar(this.bars[0]!, state.p1Health);
    this.syncBar(this.bars[1]!, state.p2Health);
    this.syncCombo(this.combos[0]!, state.p1Combo);
    this.syncCombo(this.combos[1]!, state.p2Combo);
    this.timerSeconds = state.timerSeconds;
    this.wins[0] = state.p1Wins;
    this.wins[1] = state.p2Wins;
  }

  /**
   * Avance les animations d'une frame de simulation.
   * @param dt Pas de temps en secondes (`TIMING.fixedDt`).
   * @returns void.
   */
  update(dt: number): void {
    this.updateBar(this.bars[0]!, dt);
    this.updateBar(this.bars[1]!, dt);
    this.updateCombo(this.combos[0]!);
    this.updateCombo(this.combos[1]!);
    if (this.msgFramesLeft > 0) this.msgFramesLeft--;
  }

  /**
   * Dessine le HUD (barres, combo, timer, pips, message central).
   * @param ctx Contexte 2D canvas.
   * @returns void.
   */
  render(ctx: CanvasRenderingContext2D): void {
    if (this.gradFill === null) this.buildGradients(ctx);
    const fill = this.gradFill as [CanvasGradient, CanvasGradient];
    const flash = this.gradFlash as [CanvasGradient, CanvasGradient];
    this.renderBar(ctx, 0, fill, flash);
    this.renderBar(ctx, 1, fill, flash);
    this.renderCombo(ctx, 0);
    this.renderCombo(ctx, 1);
    this.renderTimer(ctx);
    this.renderPips(ctx, 0);
    this.renderPips(ctx, 1);
    this.renderMessage(ctx);
  }

  /** Déclenche le message FIGHT!. @returns void. */
  notifyFight(): void { this.notify('FIGHT!', HUD_CFG.fightFrames); }
  /** Déclenche le message K.O. (écrase le message courant). @returns void. */
  notifyKo(): void { this.notify('K.O.', HUD_CFG.koFrames); }
  /** Déclenche le message PERFECT (écrase le message courant). @returns void. */
  notifyPerfect(): void { this.notify('PERFECT', HUD_CFG.perfectFrames); }

  /**
   * Réinitialise le HUD : ghost = vie affichée, combos et message purgés.
   * @returns void.
   */
  reset(): void {
    for (let i = 0; i < 2; i++) {
      const b = this.bars[i]!;
      b.shown = FIGHTER.maxHealth;
      b.ghost = FIGHTER.maxHealth;
      b.delayFrames = 0;
      b.flashFrames = 0;
      b.prev = FIGHTER.maxHealth;
      const c = this.combos[i]!;
      c.count = 0;
      c.appearFrames = 0;
      c.fadeFrames = 0;
    }
    this.msgFramesLeft = 0;
  }

  /** Remplit le slot unique de message central avec la durée donnée. */
  private notify(key: MsgKey, frames: number): void {
    this.msgText = key;
    this.msgStyle = MSG_COLORS[key]!;
    this.msgFramesLeft = frames;
    this.msgTotalFrames = Math.max(1, frames);
  }

  /** Met à jour une barre : détection de baisse/hausse de vie. */
  private syncBar(bar: BarState, health: number): void {
    const h = clamp(health, 0, FIGHTER.maxHealth);
    if (h < bar.prev) {
      // La traîne part de la valeur précédente et se referme sur la vie courante.
      bar.ghost = Math.max(bar.ghost, bar.prev);
      bar.delayFrames = HUD_CFG.ghostDelayFrames;
      bar.flashFrames = HUD_CFG.flashFrames;
    } else if (h > bar.prev) {
      bar.ghost = h;
    }
    bar.shown = h;
    bar.prev = h;
  }

  /** Avance une barre : refermeture du ghost après le délai, décrément du flash. */
  private updateBar(bar: BarState, dt: number): void {
    if (bar.delayFrames > 0) {
      bar.delayFrames--;
    } else {
      bar.ghost = Math.max(bar.shown, approach(bar.ghost, bar.shown, HUD_CFG.ghostDrainPerSecond * dt));
    }
    if (bar.flashFrames > 0) bar.flashFrames--;
  }

  /** Met à jour un compteur de combo : pop à la hausse, fade au retour à 0. */
  private syncCombo(combo: ComboState, count: number): void {
    const c = Math.max(0, Math.floor(count));
    if (c > combo.count) combo.appearFrames = HUD_CFG.comboPopFrames;
    if (c === 0 && combo.count > 0) combo.fadeFrames = HUD_CFG.comboFadeFrames;
    combo.count = c;
  }

  /** Avance un compteur de combo. */
  private updateCombo(combo: ComboState): void {
    if (combo.appearFrames > 0) combo.appearFrames--;
    if (combo.fadeFrames > 0) combo.fadeFrames--;
  }

  /** Crée les 4 dégradés de remplissage (2 joueurs × normal/flash). */
  private buildGradients(ctx: CanvasRenderingContext2D): void {
    const a = ctx.createLinearGradient(HUD_CFG.barMargin, 0, RESOLUTION.width - HUD_CFG.barMargin, 0);
    const b = ctx.createLinearGradient(HUD_CFG.barMargin, 0, RESOLUTION.width - HUD_CFG.barMargin, 0);
    const fa = ctx.createLinearGradient(HUD_CFG.barMargin, 0, RESOLUTION.width - HUD_CFG.barMargin, 0);
    const fb = ctx.createLinearGradient(HUD_CFG.barMargin, 0, RESOLUTION.width - HUD_CFG.barMargin, 0);
    a.addColorStop(0, paletteOf(0).glow);
    a.addColorStop(1, paletteOf(0).accent);
    b.addColorStop(0, paletteOf(1).accent);
    b.addColorStop(1, paletteOf(1).glow);
    fa.addColorStop(0, PALETTE.white);
    fa.addColorStop(1, paletteOf(0).accent);
    fb.addColorStop(0, paletteOf(1).accent);
    fb.addColorStop(1, PALETTE.white);
    this.gradFill = [a, b];
    this.gradFlash = [fa, fb];
  }

  /** Dessine la barre de vie d'un joueur (rail, ghost, remplissage, cadre néon). */
  private renderBar(ctx: CanvasRenderingContext2D, side: Side, fill: [CanvasGradient, CanvasGradient], flash: [CanvasGradient, CanvasGradient]): void {
    const bar = this.bars[side]!;
    const x = side === 0 ? HUD_CFG.barMargin : RESOLUTION.width - HUD_CFG.barMargin - HUD_CFG.barWidth;
    const y = HUD_CFG.barTop;
    const w = HUD_CFG.barWidth;
    const h = HUD_CFG.barHeight;
    const fw = w * clamp(bar.shown / FIGHTER.maxHealth, 0, 1);
    const gw = w * clamp(bar.ghost / FIGHTER.maxHealth, 0, 1);
    // Rail.
    ctx.fillStyle = PALETTE.hudTrack;
    ctx.fillRect(x, y, w, h);
    // Traîne de dégâts entre la vie affichée et le ghost.
    if (gw > fw) {
      ctx.fillStyle = PALETTE.hudGhost;
      if (side === 0) ctx.fillRect(x + w - gw, y, gw - fw, h);
      else ctx.fillRect(x + fw, y, gw - fw, h);
    }
    // Remplissage (P1 ancré à droite → se vide vers la gauche ; P2 miroir).
    if (fw > 0) {
      ctx.fillStyle = bar.flashFrames > 0 ? flash[side]! : fill[side]!;
      if (side === 0) ctx.fillRect(x + w - fw, y, fw, h);
      else ctx.fillRect(x, y, fw, h);
    }
    // Cadre néon (4 traits).
    const style = this.styles[side]!;
    drawNeonLine(ctx, x, y, x + w, y, style);
    drawNeonLine(ctx, x, y + h, x + w, y + h, style);
    drawNeonLine(ctx, x, y, x, y + h, style);
    drawNeonLine(ctx, x + w, y, x + w, y + h, style);
  }

  /** Dessine le compteur de combo d'un joueur sous sa barre (pop + fade). */
  private renderCombo(ctx: CanvasRenderingContext2D, side: Side): void {
    const combo = this.combos[side]!;
    if (combo.count <= 0 && combo.fadeFrames <= 0) return;
    const alpha = combo.fadeFrames > 0 ? combo.fadeFrames / HUD_CFG.comboFadeFrames : 1;
    const pop = combo.appearFrames > 0 ? easeOutBack(1 - combo.appearFrames / HUD_CFG.comboPopFrames) : 1;
    const x = side === 0 ? HUD_CFG.barMargin : RESOLUTION.width - HUD_CFG.barMargin;
    const y = HUD_CFG.barTop + HUD_CFG.barHeight + HUD_CFG.comboOffsetY;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.translate(x, y);
    ctx.scale(pop, pop);
    drawNeonText(ctx, `${combo.count} HITS`, 0, 0, this.comboStyles[side]!);
    ctx.restore();
  }

  /** Dessine le timer central (rouge sous/égal à `HUD.timerLowSeconds`). */
  private renderTimer(ctx: CanvasRenderingContext2D): void {
    const shown = Math.ceil(clamp(this.timerSeconds, 0, ROUND.duration));
    ctx.save();
    ctx.font = HUD_CFG.timerFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = shown <= HUD_CFG.timerLowSeconds ? PALETTE.damageRed : PALETTE.white;
    ctx.fillText(String(shown), RESOLUTION.width / 2, HUD_CFG.barTop + HUD_CFG.barHeight / 2);
    ctx.restore();
  }

  /** Dessine un rang de pips (losanges) de part et d'autre du timer. */
  private renderPips(ctx: CanvasRenderingContext2D, side: Side): void {
    const palette = paletteOf(side);
    const cy = HUD_CFG.barTop + HUD_CFG.barHeight / 2;
    const step = HUD_CFG.pipRadius * 2 + HUD_CFG.pipGap;
    const base = RESOLUTION.width / 2 + (side === 0 ? -1 : 1) * (HUD_CFG.pipRadius * 2 + HUD_CFG.pipGap * 3);
    for (let i = 0; i < ROUND.roundsToWin; i++) {
      const cx = base + (side === 0 ? -1 : 1) * i * step;
      this.drawPip(ctx, cx, cy, i < this.wins[side]!, palette);
    }
  }

  /** Dessine un pip losange : plein (accent) si gagné, contour néon sinon. */
  private drawPip(ctx: CanvasRenderingContext2D, cx: number, cy: number, filled: boolean, palette: FighterPalette): void {
    const r = HUD_CFG.pipRadius;
    if (filled) {
      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.fill();
      return;
    }
    const style = this.pipStyle;
    drawNeonLine(ctx, cx, cy - r, cx + r, cy, style);
    drawNeonLine(ctx, cx + r, cy, cx, cy + r, style);
    drawNeonLine(ctx, cx, cy + r, cx - r, cy, style);
    drawNeonLine(ctx, cx - r, cy, cx, cy - r, style);
  }

  /** Dessine le message central (FIGHT!/K.O./PERFECT) avec entrée pop et sortie fondu. */
  private renderMessage(ctx: CanvasRenderingContext2D): void {
    if (this.msgFramesLeft <= 0) return;
    const remaining = this.msgFramesLeft / this.msgTotalFrames;
    const elapsed = 1 - remaining;
    let scale = 1;
    if (elapsed < HUD_CFG.msgPopFraction) scale = easeOutBack(elapsed / HUD_CFG.msgPopFraction);
    const alpha = remaining < HUD_CFG.msgFadeFraction ? remaining / HUD_CFG.msgFadeFraction : 1;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.translate(RESOLUTION.width / 2, RESOLUTION.height * HUD_CFG.msgY);
    ctx.scale(scale, scale);
    drawNeonText(ctx, this.msgText, 0, 0, { glow: this.msgStyle.glow, core: this.msgStyle.core, font: RENDER.titleFont });
    ctx.restore();
  }
}
