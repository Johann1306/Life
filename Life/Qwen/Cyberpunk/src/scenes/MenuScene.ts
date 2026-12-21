/**
 * Menu principal (T-021) : titre néon animé (double glow + flottement) et
 * liste verticale d'options naviguée au clavier (P1 ou P2, mêmes touches).
 *
 * Navigation :
 * - `menuUp` / `menuDown` : déplace la sélection avec rebouclage circulaire ;
 * - `menuConfirm` : valide l'option courante → `options.onSelect(item)` ;
 * - `menuBack` (Échap) : quitte → `options.onQuit()` (le menu étant la scène
 *   racine, Échap n'a pas de « retour » : il ferme le jeu).
 *
 * Aucune allocation par frame : styles néon, libellés et état sont créés une
 * seule fois (constructeur / `enter`). Aucun accès au DOM au niveau module.
 */
import { RESOLUTION, MENU, RENDER, UI } from '../config/GameConfig';
import { PALETTE } from '../config/Colors';
import { drawNeonText } from '../effects/NeonGlow';
import type { NeonStyle } from '../effects/NeonGlow';
import type { Scene } from './Scene';
import type { Input } from '../core/Input';
import type { AudioManager } from '../audio/AudioManager';

/** Identifiant d'une option du menu principal. */
export type MenuItemId = 'solo' | 'twoPlayers' | 'options' | 'quit';

/** Callbacks du menu : validation d'une option et sortie. */
export interface MenuSceneOptions {
  /** Appelé quand une option est validée (menuConfirm). */
  readonly onSelect: (item: MenuItemId) => void;
  /** Appelé quand le menu est quitté (menuBack / Échap). */
  readonly onQuit: () => void;
}

/** Style néon mutable (champs de {@link NeonStyle} en écriture). */
type MutableNeonStyle = { -readonly [K in keyof NeonStyle]: NeonStyle[K] };

/** Ordre d'affichage des options du menu. */
const ITEM_ORDER: readonly MenuItemId[] = ['solo', 'twoPlayers', 'options', 'quit'];

/** Libellés affichés, une ligne par option. */
const ITEM_LABELS: Readonly<Record<MenuItemId, string>> = {
  solo: 'Solo',
  twoPlayers: '2 Joueurs',
  options: 'Options',
  quit: 'Quitter',
};

/**
 * Menu principal : implements {@link Scene}.
 * L'audio est optionnel (défaut `null`) : SFX `menu_move` / `menu_select` et
 * BGM `menu_theme`, tous déjà déclarés dans `SFX_NAMES` / `BGM_NAMES`.
 */
export class MenuScene implements Scene {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly input: Input;
  private readonly options: MenuSceneOptions;
  private readonly audio: AudioManager | null;

  /** Index de l'option sélectionnée dans {@link ITEM_ORDER}. */
  private selectedIndex = 0;
  /** Temps écoulé depuis `enter()` (s), pilote les animations. */
  private time = 0;

  /** Styles néon pré-alloués (jamais recréés au rendu). */
  private readonly idleStyle: MutableNeonStyle;
  private readonly selectedStyle: MutableNeonStyle;
  private readonly cursorStyle: NeonStyle;
  private readonly optionY: readonly number[];

  /**
   * Sprites néon pré-rastérisés hors écran (navigateur uniquement, `null` en
   * node/tests unitaires) : `titleGlow` = [passe rose, passe cyan] du titre
   * (halo seul) ; `optionGlow[i]` = [option i non sélectionnée (halo + core),
   * option i sélectionnée (halo seul)]. Le `shadowBlur` par frame étant très
   * coûteux en raster logiciel (gate FPS e2e headless), il est rastérisé une
   * seule fois puis blitté via `drawImage`.
   */
  private readonly titleGlow: readonly HTMLCanvasElement[] | null;
  private readonly optionGlow: readonly (readonly HTMLCanvasElement[])[] | null;

  /**
   * @param ctx Contexte 2D du canvas.
   * @param input Entrées clavier (partagées avec le `Game`).
   * @param options Callbacks `onSelect` / `onQuit`.
   * @param audio Gestionnaire audio optionnel (`null` = silencieux).
   */
  constructor(ctx: CanvasRenderingContext2D, input: Input, options: MenuSceneOptions, audio: AudioManager | null = null) {
    this.ctx = ctx;
    this.input = input;
    this.options = options;
    this.audio = audio;

    const font = MENU.optionFont;
    this.idleStyle = { glow: PALETTE.menuIdle, core: PALETTE.menuIdle, blur: MENU.glowBlurMax, font };
    this.selectedStyle = { glow: PALETTE.menuSelected, core: PALETTE.white, blur: MENU.glowBlurMax, font };
    this.cursorStyle = { glow: PALETTE.menuSelected, core: PALETTE.menuSelected, blur: MENU.glowBlurMax, width: 4 };

    const top = RESOLUTION.height * MENU.optionsTop;
    const ys: number[] = [];
    for (let i = 0; i < ITEM_ORDER.length; i++) ys.push(top + i * MENU.optionsGap);
    this.optionY = ys;

    // Sprites hors écran : navigateur seulement (aucun accès DOM au niveau
    // module ; en node, `document` est indéfini → chemin direct au rendu).
    if (typeof document !== 'undefined') {
      this.titleGlow = [
        this.makeGlowSprite(UI.titleText, PALETTE.titlePink, MENU.glowBlurMax, RENDER.titleFont, false),
        this.makeGlowSprite(UI.titleText, PALETTE.titleCyan, MENU.glowBlurMax, RENDER.titleFont, false),
      ];
      this.optionGlow = ITEM_ORDER.map((item) => {
        const label = ITEM_LABELS[item];
        return [
          this.makeGlowSprite(label, PALETTE.menuIdle, MENU.glowBlurMax, MENU.optionFont, true),
          this.makeGlowSprite(label, PALETTE.menuSelected, MENU.glowBlurMax, MENU.optionFont, false),
        ];
      });
    } else {
      this.titleGlow = null;
      this.optionGlow = null;
    }
  }

  /**
   * Rastérise une fois hors écran le halo néon (et éventuellement le core net)
   * d'un texte.
   * @param text Texte à dessiner.
   * @param glow Couleur du halo (et du core si `withCore`).
   * @param blur Flou du halo (`shadowBlur`).
   * @param font Police du texte.
   * @param withCore `true` pour inclure la passe core nette (source-over).
   * @returns Le canvas pré-rastérisé, dimensionné avec la marge du flou.
   */
  private makeGlowSprite(text: string, glow: string, blur: number, font: string, withCore: boolean): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    const cctx = canvas.getContext('2d');
    if (cctx === null) throw new Error('Canvas 2D indisponible pour le sprite néon');
    cctx.font = font;
    const m = cctx.measureText(text);
    const px = /(\d+(?:\.\d+)?)px/.exec(font);
    const fallbackPx = px !== null && px[1] !== undefined ? parseFloat(px[1]) : 32;
    const textH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const pad = blur + 8;
    const w = Math.ceil(m.width) + pad * 2;
    const h = Math.ceil(textH > 0 ? textH : fallbackPx) + pad * 2;
    canvas.width = w;
    canvas.height = h;
    cctx.font = font;
    cctx.textAlign = 'center';
    cctx.textBaseline = 'middle';
    // Halo : additif + flou.
    cctx.globalCompositeOperation = 'lighter';
    cctx.fillStyle = glow;
    cctx.shadowColor = glow;
    cctx.shadowBlur = blur;
    cctx.fillText(text, w / 2, h / 2);
    if (withCore) {
      // Core : net, par-dessus.
      cctx.globalCompositeOperation = 'source-over';
      cctx.fillStyle = glow;
      cctx.shadowBlur = 0;
      cctx.fillText(text, w / 2, h / 2);
    }
    return canvas;
  }

  /** Remet le menu à zéro : première option sélectionnée, animations recalées. */
  enter(): void {
    this.selectedIndex = 0;
    this.time = 0;
    this.audio?.playBgm('menu_theme');
  }

  /** Libère l'audio du menu (no-op si aucun gestionnaire). */
  exit(): void {
    this.audio?.stopBgm();
  }

  /**
   * Simulation : avance le temps et traduit les entrées de menu en
   * changements de sélection / validation / sortie.
   * @param dt Pas de simulation en secondes.
   */
  update(dt: number): void {
    this.time += dt;
    if (this.input.justPressed('p1', 'menuUp') || this.input.justPressed('p2', 'menuUp')) this.move(-1);
    if (this.input.justPressed('p1', 'menuDown') || this.input.justPressed('p2', 'menuDown')) this.move(1);
    if (this.input.justPressed('p1', 'menuConfirm') || this.input.justPressed('p2', 'menuConfirm')) this.confirm();
    if (this.input.justPressed('p1', 'menuBack') || this.input.justPressed('p2', 'menuBack')) this.options.onQuit();
  }

  /**
   * Rendu : fond noir, titre néon animé, options (sélectionnée mise à
   * l'échelle et pulsée) et curseur.
   * @param _alpha Fraction du pas restant (non utilisée : animations en temps continu).
   */
  render(_alpha: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = PALETTE.deepBlack;
    ctx.fillRect(0, 0, RESOLUTION.width, RESOLUTION.height);

    this.renderTitle();
    this.renderOptions();
  }

  /** Décale la sélection de `delta` cases avec rebouclage circulaire. */
  private move(delta: number): void {
    const n = ITEM_ORDER.length;
    const next = (this.selectedIndex + delta + n) % n;
    if (next === this.selectedIndex) return;
    this.selectedIndex = next;
    this.audio?.playSfx('menu_move');
  }

  /** Valide l'option courante (SFX + callback). */
  private confirm(): void {
    this.audio?.playSfx('menu_select');
    const item = ITEM_ORDER[this.selectedIndex];
    if (item !== undefined) this.options.onSelect(item);
  }

  /**
   * Titre néon : double glow (rose puis cyan) pulsé + flottement.
   * Navigateur : sprites pré-rastérisés blittés avec un `globalAlpha` variable
   * (le `shadowBlur` par frame est trop coûteux en raster logiciel headless).
   * Node : `fillText` directs avec flou constant.
   */
  private renderTitle(): void {
    const ctx = this.ctx;
    const t = this.time;
    const pulse = 0.5 + 0.5 * Math.sin(2 * Math.PI * MENU.titlePulseHz * t);
    const bob = MENU.titleBobPx * Math.sin(2 * Math.PI * MENU.titleBobHz * t);
    const cx = RESOLUTION.width / 2;
    const cy = RESOLUTION.height * 0.3 + bob;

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
        // Core franc sans ombre : le texte reste opaque quelle que soit `pulse`.
        ctx.globalAlpha = 1;
        ctx.font = RENDER.titleFont;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = PALETTE.titleCyan;
        ctx.fillText(UI.titleText, cx, cy);
        ctx.restore();
        return;
      }
    }

    ctx.save();
    ctx.font = RENDER.titleFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowBlur = MENU.glowBlurMax;

    ctx.shadowColor = PALETTE.titlePink;
    ctx.globalAlpha = pulse;
    ctx.fillStyle = PALETTE.titlePink;
    ctx.fillText(UI.titleText, cx, cy);

    ctx.shadowColor = PALETTE.titleCyan;
    ctx.globalAlpha = 1 - pulse;
    ctx.fillStyle = PALETTE.titleCyan;
    ctx.fillText(UI.titleText, cx, cy);

    // Core franc sans ombre : le texte reste opaque quelle que soit `pulse`.
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ctx.fillStyle = PALETTE.titleCyan;
    ctx.fillText(UI.titleText, cx, cy);
    ctx.restore();
  }

  /**
   * Options : non sélectionnées en `menuIdle` (alpha réduit), sélectionnée en
   * `menuSelected` (pulsée). Navigateur : sprites pré-rastérisés ; node :
   * `drawNeonText` directs.
   */
  private renderOptions(): void {
    const ctx = this.ctx;
    const cx = RESOLUTION.width / 2;
    const pulse = 0.5 + 0.5 * Math.sin(2 * Math.PI * MENU.glowPulseHz * this.time);
    this.selectedStyle.blur = MENU.glowBlurMax * pulse;

    const sprites = this.optionGlow;
    if (sprites !== null) {
      for (let i = 0; i < ITEM_ORDER.length; i++) {
        const item = ITEM_ORDER[i];
        const label = item !== undefined ? ITEM_LABELS[item] : '';
        const y = this.optionY[i] ?? 0;
        const pair = sprites[i];
        const idle = pair?.[0];
        const sel = pair?.[1];
        if (idle === undefined || sel === undefined) continue;
        if (i === this.selectedIndex) {
          // Sélection : mise à l'échelle autour du centre de l'option.
          ctx.save();
          ctx.translate(cx, y);
          ctx.scale(MENU.selectedScale, MENU.selectedScale);
          // Halo pulsé via l'alpha (le flou variable par frame est trop coûteux).
          ctx.globalAlpha = 0.3 + 0.7 * pulse;
          ctx.drawImage(sel, -sel.width / 2, -sel.height / 2);
          // Core net opaque par-dessus.
          ctx.globalAlpha = 1;
          ctx.font = MENU.optionFont;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = PALETTE.white;
          ctx.fillText(label, 0, 0);
          ctx.restore();
          this.drawCursor(cx, y);
        } else {
          // Non sélectionnée : opacité réduite (MENU.idleAlpha).
          ctx.save();
          ctx.globalAlpha = MENU.idleAlpha;
          ctx.drawImage(idle, cx - idle.width / 2, y - idle.height / 2);
          ctx.restore();
        }
      }
      return;
    }

    for (let i = 0; i < ITEM_ORDER.length; i++) {
      const item = ITEM_ORDER[i];
      const label = item !== undefined ? ITEM_LABELS[item] : '';
      const y = this.optionY[i] ?? 0;
      if (i === this.selectedIndex) {
        // Sélection : mise à l'échelle autour du centre de l'option.
        ctx.save();
        ctx.translate(cx, y);
        ctx.scale(MENU.selectedScale, MENU.selectedScale);
        drawNeonText(ctx, label, 0, 0, this.selectedStyle);
        ctx.restore();
        this.drawCursor(cx, y);
      } else {
        // Non sélectionnée : opacité réduite (MENU.idleAlpha).
        ctx.save();
        ctx.globalAlpha = MENU.idleAlpha;
        drawNeonText(ctx, label, cx, y, this.idleStyle);
        ctx.restore();
      }
    }
  }

  /** Curseur « chevron » à gauche de l'option sélectionnée. */
  private drawCursor(cx: number, y: number): void {
    const ctx = this.ctx;
    const x = cx - 220;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = this.cursorStyle.glow;
    ctx.shadowColor = this.cursorStyle.glow;
    ctx.shadowBlur = this.cursorStyle.blur ?? 0;
    ctx.lineWidth = (this.cursorStyle.width ?? 4) * 1.6;
    ctx.beginPath();
    ctx.moveTo(x - 10, y - 12);
    ctx.lineTo(x, y);
    ctx.lineTo(x - 10, y + 12);
    ctx.stroke();
    ctx.restore();
  }
}
