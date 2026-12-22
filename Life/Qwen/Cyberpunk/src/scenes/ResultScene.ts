/**
 * Écran de résultat (T-025) : affiche le vainqueur (« WINNER : PLAYER 1/2 »
 * ou « DRAW »), le score de manches et deux boutons néon (Rejouer / Menu).
 *
 * Navigation (identique au {@link MenuScene}) :
 * - `menuUp` / `menuDown` (P1 ou P2) : bascule la sélection (circulaire) ;
 * - `menuConfirm` : valide le bouton courante → `options.onReplay()` ou
 *   `options.onMenu()` ; émis au plus une fois par `enter()` (garde `fired`) ;
 * - `menuBack` (Échap) : → `options.onMenu()`.
 *
 * Aucune allocation par frame : styles, libellés et sprites néon pré-rastérisés
 * (navigateur) sont créés une seule fois. Aucun `Math.random`, aucun timer,
 * aucun listener ; testable sous Node (pas d'accès DOM au niveau module).
 */
import { RESOLUTION, RESULT_SCENE } from '../config/GameConfig';
import { PALETTE } from '../config/Colors';
import { drawNeonText } from '../effects/NeonGlow';
import type { NeonStyle } from '../effects/NeonGlow';
import type { Scene } from './Scene';
import type { Input } from '../core/Input';
import type { AudioManager } from '../audio/AudioManager';
import type { MatchResult } from './FightScene';

/** Identifiant d'un bouton de l'écran de résultat. */
export type ResultButtonId = 'replay' | 'menu';

/** Callbacks de l'écran de résultat. */
export interface ResultSceneOptions {
  /** Résultat du match à afficher. */
  readonly result: MatchResult;
  /** Appelé une fois quand « Rejouer » est validé. */
  readonly onReplay: () => void;
  /** Appelé quand « Menu » est validé ou via Échap. */
  readonly onMenu: () => void;
}

/** Style néon mutable (champs de {@link NeonStyle} en écriture). */
type MutableNeonStyle = { -readonly [K in keyof NeonStyle]: NeonStyle[K] };

/** Libellés des boutons, dans l'ordre de navigation. */
const BUTTON_LABELS: readonly [string, string] = ['Rejouer', 'Menu'];

/** Libellé du titre selon le vainqueur. */
function winnerTitle(winner: 'p1' | 'p2' | null): string {
  if (winner === 'p1') return 'WINNER : PLAYER 1';
  if (winner === 'p2') return 'WINNER : PLAYER 2';
  return 'DRAW';
}

/**
 * Écran de résultat : implements {@link Scene}.
 * L'audio est optionnel (défaut `null`) : SFX `menu_move` / `menu_select` et
 * BGM {@link RESULT_SCENE.bgm}.
 */
export class ResultScene implements Scene {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly input: Input;
  private readonly options: ResultSceneOptions;
  private readonly audio: AudioManager | null;

  /** Index du bouton sélectionné (0 = Rejouer, 1 = Menu). */
  private selected: 0 | 1 = 0;
  /** Compteur interne d'animation (frames simulées, incrémenté dans `update`). */
  private frames = 0;
  /** Vrai dès qu'un callback de validation a été émis (garde anti double-clic). */
  private fired = false;

  /** Police du titre (RENDER.titleFont) et des boutons. */
  private readonly titleFont: string;
  private readonly buttonFont: string;
  /** Styles néon réutilisés (jamais recréés au rendu). */
  private readonly titleStyle: MutableNeonStyle;
  private readonly scoreStyle: NeonStyle;
  private readonly buttonStyles: readonly [MutableNeonStyle, MutableNeonStyle];

  /**
   * Sprites néon pré-rastérisés hors écran (navigateur uniquement, `null` en
   * node/tests) : `titleGlow` = [passe rose, passe cyan] ; `buttonGlow[i]` =
   * [bouton i idle, bouton i sélectionné]. Évite le `shadowBlur` par frame.
   */
  private readonly titleGlow: readonly HTMLCanvasElement[] | null;
  private readonly buttonGlow: readonly (readonly HTMLCanvasElement[])[] | null;

  /**
   * @param ctx Contexte 2D du canvas.
   * @param input Entrées clavier (partagées avec le `Game`).
   * @param options Résultat du match et callbacks `onReplay` / `onMenu`.
   * @param audio Gestionnaire audio optionnel (`null` = silencieux).
   */
  constructor(ctx: CanvasRenderingContext2D, input: Input, options: ResultSceneOptions, audio: AudioManager | null = null) {
    this.ctx = ctx;
    this.input = input;
    this.options = options;
    this.audio = audio;

    this.titleFont = 'bold 64px "Segoe UI", Arial, sans-serif';
    this.buttonFont = 'bold 32px "Segoe UI", Arial, sans-serif';
    this.titleStyle = { glow: PALETTE.titlePink, core: PALETTE.titleCyan, blur: 30, font: this.titleFont };
    this.scoreStyle = { glow: PALETTE.menuIdle, core: PALETTE.white, blur: 12, font: 'bold 28px "Segoe UI", Arial, sans-serif' };
    this.buttonStyles = [
      { glow: PALETTE.menuIdle, core: PALETTE.menuIdle, blur: 30, font: this.buttonFont },
      { glow: PALETTE.menuSelected, core: PALETTE.white, blur: 30, font: this.buttonFont },
    ];

    if (typeof document !== 'undefined') {
      this.titleGlow = [
        this.makeGlowSprite(winnerTitle(options.result.winner), PALETTE.titlePink, this.titleFont),
        this.makeGlowSprite(winnerTitle(options.result.winner), PALETTE.titleCyan, this.titleFont),
      ];
      this.buttonGlow = BUTTON_LABELS.map((label) => [
        this.makeButtonSprite(label, PALETTE.menuIdle, false),
        this.makeButtonSprite(label, PALETTE.menuSelected, true),
      ]);
    } else {
      this.titleGlow = null;
      this.buttonGlow = null;
    }
  }

  /**
   * Rastérise une fois hors écran le halo néon (et éventuellement le core net)
   * d'un texte.
   * @param text Texte à dessiner.
   * @param glow Couleur du halo (et du core si `withCore`).
   * @param font Police du texte.
   * @param withCore `true` pour inclure la passe core nette (source-over).
   * @returns Le canvas pré-rastérisé, dimensionné avec la marge du flou.
   */
  private makeGlowSprite(text: string, glow: string, font: string, withCore = true): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    const cctx = canvas.getContext('2d');
    if (cctx === null) throw new Error('Canvas 2D indisponible pour le sprite néon');
    cctx.font = font;
    const m = cctx.measureText(text);
    const px = /(\d+(?:\.\d+)?)px/.exec(font);
    const fallbackPx = px !== null && px[1] !== undefined ? parseFloat(px[1]) : 32;
    const textH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const blur = 30;
    const pad = blur + 8;
    const w = Math.ceil(m.width) + pad * 2;
    const h = Math.ceil(textH > 0 ? textH : fallbackPx) + pad * 2;
    canvas.width = w;
    canvas.height = h;
    cctx.font = font;
    cctx.textAlign = 'center';
    cctx.textBaseline = 'middle';
    cctx.globalCompositeOperation = 'lighter';
    cctx.fillStyle = glow;
    cctx.shadowColor = glow;
    cctx.shadowBlur = blur;
    cctx.fillText(text, w / 2, h / 2);
    if (withCore) {
      cctx.globalCompositeOperation = 'source-over';
      cctx.fillStyle = glow;
      cctx.shadowBlur = 0;
      cctx.fillText(text, w / 2, h / 2);
    }
    return canvas;
  }

  /**
   * Rastérise une fois hors écran un bouton néon : cadre arrondi flouté +
   * libellé (core net si `withCore`).
   * @param label Libellé du bouton.
   * @param glow Couleur néon.
   * @param withCore `true` pour un libellé en `PALETTE.white`.
   * @returns Le canvas pré-rastérisé.
   */
  private makeButtonSprite(label: string, glow: string, withCore: boolean): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    const cctx = canvas.getContext('2d');
    if (cctx === null) throw new Error('Canvas 2D indisponible pour le sprite bouton');
    const pad = 38;
    canvas.width = RESULT_SCENE.buttonWidthPx + pad * 2;
    canvas.height = RESULT_SCENE.buttonHeightPx + pad * 2;
    cctx.font = this.buttonFont;
    cctx.textAlign = 'center';
    cctx.textBaseline = 'middle';
    cctx.shadowColor = glow;
    cctx.shadowBlur = 30;
    cctx.strokeStyle = glow;
    cctx.lineWidth = 3;
    cctx.strokeRect(pad, pad, RESULT_SCENE.buttonWidthPx, RESULT_SCENE.buttonHeightPx);
    cctx.fillStyle = withCore ? PALETTE.white : glow;
    cctx.shadowBlur = withCore ? 12 : 30;
    cctx.fillText(label, canvas.width / 2, canvas.height / 2);
    return canvas;
  }

  /** Index du bouton sélectionné (0 = Rejouer, 1 = Menu) — lecture pour tests. */
  get selectedButton(): ResultButtonId {
    return this.selected === 0 ? 'replay' : 'menu';
  }

  /** Remet l'écran à zéro : première sélection, animations recalées, BGM. */
  enter(): void {
    this.selected = 0;
    this.frames = 0;
    this.fired = false;
    this.audio?.playBgm(RESULT_SCENE.bgm);
  }

  /** Libère l'audio (no-op si aucun gestionnaire). */
  exit(): void {
    this.audio?.stopBgm();
  }

  /**
   * Simulation : avance le compteur d'animation et traduit les entrées.
   * @param dt Pas de simulation en secondes.
   */
  update(dt: number): void {
    this.frames += dt * 60;
    if (this.input.justPressed('p1', 'menuUp') || this.input.justPressed('p2', 'menuUp')) this.move(-1);
    if (this.input.justPressed('p1', 'menuDown') || this.input.justPressed('p2', 'menuDown')) this.move(1);
    if (this.input.justPressed('p1', 'menuConfirm') || this.input.justPressed('p2', 'menuConfirm')) this.confirm();
    if (this.input.justPressed('p1', 'menuBack') || this.input.justPressed('p2', 'menuBack')) this.options.onMenu();
  }

  /**
   * Rendu : fond sombre, titre néon pulsé + flottant, score, deux boutons.
   * @param _alpha Fraction du pas restant (non utilisée : animations en temps continu).
   */
  render(_alpha: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = PALETTE.deepBlack;
    ctx.fillRect(0, 0, RESOLUTION.width, RESOLUTION.height);

    const cx = RESOLUTION.width / 2;
    const pulse = RESULT_SCENE.neonPulseMin +
      (1 - RESULT_SCENE.neonPulseMin) * 0.5 * (1 + Math.sin(2 * Math.PI * RESULT_SCENE.neonPulseHz * (this.frames / 60)));
    const bob = RESULT_SCENE.floatAmplitudePx * Math.sin(2 * Math.PI * RESULT_SCENE.floatPeriodHz * (this.frames / 60));

    this.renderTitle(cx, RESULT_SCENE.titleY + bob, pulse);
    const wins = this.options.result.wins;
    const score = `${wins[0]} - ${wins[1]}`;
    this.drawText(score, cx, RESULT_SCENE.scoreY, this.scoreStyle);
    this.renderButtons(cx);
  }

  /**
   * Titre : double passe néon pulsée (navigateur : sprites blittés ; node :
   * `drawNeonText` avec flou constant).
   */
  private renderTitle(cx: number, cy: number, pulse: number): void {
    const ctx = this.ctx;
    const sprites = this.titleGlow;
    if (sprites !== null) {
      const pink = sprites[0];
      const cyan = sprites[1];
      if (pink !== undefined && cyan !== undefined) {
        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.drawImage(pink, cx - pink.width / 2, cy - pink.height / 2);
        ctx.globalAlpha = 1 - pulse;
        ctx.drawImage(cyan, cx - cyan.width / 2, cy - cyan.height / 2);
        ctx.globalAlpha = 1;
        ctx.font = this.titleFont;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = PALETTE.titleCyan;
        ctx.fillText(winnerTitle(this.options.result.winner), cx, cy);
        ctx.restore();
        return;
      }
    }
    this.titleStyle.blur = 30 * pulse;
    this.drawText(winnerTitle(this.options.result.winner), cx, cy, this.titleStyle);
  }

  /** Texte néon simple (core net par-dessus le halo). */
  private drawText(text: string, x: number, y: number, style: NeonStyle): void {
    drawNeonText(this.ctx, text, x, y, style);
  }

  /** Deux boutons néon empilés (sélection pulsée, idle atténuée). */
  private renderButtons(cx: number): void {
    const ctx = this.ctx;
    const pulse = RESULT_SCENE.neonPulseMin +
      (1 - RESULT_SCENE.neonPulseMin) * 0.5 * (1 + Math.sin(2 * Math.PI * RESULT_SCENE.neonPulseHz * (this.frames / 60)));
    const sprites = this.buttonGlow;
    for (let i = 0; i < 2; i++) {
      const y = RESULT_SCENE.buttonsY + i * RESULT_SCENE.buttonSpacingPx;
      const isSelected = i === this.selected;
      if (sprites !== null) {
        const sprite = sprites[i]?.[isSelected ? 1 : 0];
        if (sprite !== undefined) {
          ctx.save();
          ctx.globalAlpha = isSelected ? pulse : 0.5;
          ctx.drawImage(sprite, cx - sprite.width / 2, y - sprite.height / 2);
          ctx.restore();
          continue;
        }
      }
      const style = this.buttonStyles[i]!;
      ctx.save();
      ctx.globalAlpha = isSelected ? 1 : 0.6;
      ctx.strokeStyle = style.glow;
      ctx.shadowColor = style.glow;
      ctx.shadowBlur = style.blur ?? 0;
      ctx.lineWidth = 3;
      ctx.strokeRect(cx - RESULT_SCENE.buttonWidthPx / 2, y - RESULT_SCENE.buttonHeightPx / 2,
        RESULT_SCENE.buttonWidthPx, RESULT_SCENE.buttonHeightPx);
      ctx.fillStyle = style.core;
      ctx.font = this.buttonFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(BUTTON_LABELS[i] ?? '', cx, y);
      ctx.restore();
    }
  }

  /** Bascule la sélection (2 boutons, circulaire) ; SFX si changement. */
  private move(delta: number): void {
    if (this.fired) return;
    const next = ((this.selected + delta + 2) % 2) as 0 | 1;
    if (next === this.selected) return;
    this.selected = next;
    this.audio?.playSfx('menu_move');
  }

  /** Valide le bouton courant ; émet au plus une fois par `enter()`. */
  private confirm(): void {
    if (this.fired) return;
    this.fired = true;
    this.audio?.playSfx('menu_select');
    if (this.selected === 0) this.options.onReplay();
    else this.options.onMenu();
  }
}
