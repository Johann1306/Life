/**
 * Arène cyberpunk (T-023) : décor de fond de combat dessiné derrière les
 * stickmen (utilisé par le FightScene, T-022).
 *
 * Ce n'est volontairement PAS une Scene : c'est un objet de rendu simple
 * (`update(dt)` puis `render(parallaxX)` chaque frame).
 *
 * Contrats :
 * - toutes les positions dérivent de `RESOLUTION` / `PHYSICS.groundY` ;
 * - aucun littéral couleur (uniquement `PALETTE`) ;
 * - aucune allocation par frame : gradients, silhouettes, fenêtres, pool de
 *   pluie et table de clignotement sont pré-calculés au constructeur ;
 * - déterminisme : PRNG seedé (`ARENA.seed`), `reset()` rejoue l'état initial ;
 * - la bande y ≈ 450..620 (stickmen) ne contient aucun glow animé clair :
 *   uniquement le plan de sol et des silhouettes sombres.
 */
import { ARENA, PHYSICS, RESOLUTION } from '../config/GameConfig';
import { PALETTE } from '../config/Colors';
import { drawNeonLine, type NeonStyle } from '../effects/NeonGlow';

/** PRNG déterministe (mulberry32) : même graine → même séquence. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Module positif : `((v % w) + w) % w`. */
function wrap(v: number, w: number): number {
  return ((v % w) + w) % w;
}

/** Une silhouette d'immeuble (coordonnées dans le tuile de largeur `RESOLUTION.width`). */
type Building = {
  /** Abscisse gauche dans la tuile. */
  x: number;
  /** Largeur px. */
  w: number;
  /** Hauteur px au-dessus de `PHYSICS.groundY`. */
  h: number;
};

/** Une fenêtre allumée (coordonnées de tuile absolues : x dans [0, W), y écran). */
type Window = {
  /** Abscisse gauche dans la tuile. */
  x: number;
  /** Ordonnée écran (haut de la fenêtre). */
  y: number;
};

/** Un panneau holographique (coordonnées de tuile). */
type Panel = {
  /** Abscisse gauche dans la tuile. */
  x: number;
  /** Ordonnée écran du haut. */
  y: number;
  /** Largeur px. */
  w: number;
  /** Hauteur px. */
  h: number;
  /** Couleur néon du panneau (cyan ou magenta). */
  color: string;
  /** Décalage d'index dans la table de clignotement. */
  flickerOffset: number;
};

/**
 * Décor d'arène en couches parallaxées : ciel dégradé, skyline néon lointain
 * puis proche, panneaux holographiques, pluie de néon, sol réfléchissant et
 * ligne d'horizon néon.
 */
export class Arena {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly W: number = RESOLUTION.width;
  private readonly H: number = RESOLUTION.height;
  private readonly groundY: number = PHYSICS.groundY;

  /** Temps écumé depuis `reset()` (s). */
  private time: number = 0;
  /** Défilement cumulé du décor (px). */
  private scroll: number = 0;
  /** Chute cumulée de la pluie (px). */
  private rainFall: number = 0;

  private readonly skyGrad: CanvasGradient;
  private readonly floorGrad: CanvasGradient;

  private readonly far: Building[] = [];
  private readonly near: Building[] = [];
  private readonly farWindows: Window[] = [];
  private readonly nearWindows: Window[] = [];
  private readonly panels: Panel[] = [];

  /** Pool de pluie : abscisse de tuile, ordonnée initiale, multiplicateur de vitesse, 0 = cyan / 1 = magenta. */
  private readonly rainX: Float64Array;
  private readonly rainY0: Float64Array;
  private readonly rainMul: Float64Array;
  private readonly rainColor: Uint8Array;

  /** Table de clignotement [flickerMin..1], figée au constructeur. */
  private readonly flicker: Float64Array;

  /** Style néon pré-alloué de la ligne d'horizon. */
  private readonly horizonStyle: NeonStyle;

  /**
   * Construit l'arène : gradients, silhouettes, fenêtres, panneaux, pool de
   * pluie et table de clignotement sont générés une seule fois (PRNG seedé).
   * @param ctx Contexte 2D canvas cible.
   */
  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
    const rng = mulberry32(ARENA.seed);

    // Ciel : vertical, du violet-noir sombre vers l'horizon.
    this.skyGrad = ctx.createLinearGradient(0, 0, 0, this.groundY);
    this.skyGrad.addColorStop(0, PALETTE.arenaSkyTop);
    this.skyGrad.addColorStop(0.65, PALETTE.arenaSkylineFar);
    this.skyGrad.addColorStop(1, PALETTE.arenaHorizon);

    // Sol : halo près de l'horizon, noir au premier plan.
    this.floorGrad = ctx.createLinearGradient(0, this.groundY, 0, this.H);
    this.floorGrad.addColorStop(0, PALETTE.arenaFloorGlow);
    this.floorGrad.addColorStop(1, PALETTE.arenaFloorTop);

    this.buildSkyline(this.far, ARENA.skylineFarCount, rng);
    this.buildSkyline(this.near, ARENA.skylineNearCount, rng);
    this.buildWindows(this.far, this.farWindows, rng);
    this.buildWindows(this.near, this.nearWindows, rng);
    this.buildPanels(rng);

    const n = ARENA.rainCount;
    this.rainX = new Float64Array(n);
    this.rainY0 = new Float64Array(n);
    this.rainMul = new Float64Array(n);
    this.rainColor = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      this.rainX[i] = rng() * this.W;
      this.rainY0[i] = rng() * this.H;
      this.rainMul[i] = 0.7 + rng() * 0.6;
      this.rainColor[i] = rng() < 0.5 ? 0 : 1;
    }

    const size = ARENA.flickerTableSize;
    this.flicker = new Float64Array(size);
    for (let i = 0; i < size; i++) {
      this.flicker[i] = ARENA.flickerMin + (1 - ARENA.flickerMin) * rng();
    }

    this.horizonStyle = {
      glow: PALETTE.magenta,
      core: PALETTE.cyan,
      width: 2,
    };
  }

  /** Génère `count` silhouettes réparties dans la tuile de largeur W. */
  private buildSkyline(out: Building[], count: number, rng: () => number): void {
    const minH = this.groundY * ARENA.skylineMinHFrac;
    const maxH = this.groundY * ARENA.skylineMaxHFrac;
    const minW = this.W * ARENA.skylineMinWFrac;
    const maxW = this.W * ARENA.skylineMaxWFrac;
    const slot = this.W / count;
    for (let i = 0; i < count; i++) {
      out.push({
        x: i * slot + rng() * slot * 0.3,
        w: minW + rng() * (maxW - minW),
        h: minH + rng() * (maxH - minH),
      });
    }
  }

  /** Sélectionne deterministicement jusqu'à `ARENA.skylineWindowBudget` fenêtres par couche. */
  private buildWindows(buildings: Building[], out: Window[], rng: () => number): void {
    const size = ARENA.windowSize;
    for (const b of buildings) {
      if (out.length >= ARENA.skylineWindowBudget) return;
      const cols = Math.max(1, Math.floor(b.w / (size * 3)));
      const rows = Math.max(1, Math.floor(b.h / (size * 4)));
      for (let c = 0; c < cols && out.length < ARENA.skylineWindowBudget; c++) {
        for (let r = 0; r < rows && out.length < ARENA.skylineWindowBudget; r++) {
          if (rng() < 0.35) {
            out.push({
              x: b.x + size + c * size * 3,
              y: this.groundY - b.h + size + r * size * 4,
            });
          }
        }
      }
    }
  }

  /** Place les panneaux holographiques au-dessus de l'horizon, en hauteur alternée. */
  private buildPanels(rng: () => number): void {
    const count = ARENA.panelCount;
    const slot = this.W / count;
    const topLimit = this.groundY * 0.1;
    const bottomLimit = this.groundY * 0.6;
    for (let i = 0; i < count; i++) {
      const w = this.W * (0.08 + rng() * 0.06);
      const h = this.groundY * (0.12 + rng() * 0.18);
      this.panels.push({
        x: i * slot + rng() * slot * 0.4,
        y: topLimit + rng() * Math.max(1, bottomLimit - topLimit - h),
        w,
        h,
        color: i % 2 === 0 ? PALETTE.cyan : PALETTE.magenta,
        flickerOffset: Math.floor(rng() * ARENA.flickerTableSize),
      });
    }
  }

  /**
   * Avance le décor : temps, défilement lent et chute de la pluie.
   * @param dt Pas de temps en secondes.
   * @param cameraX Décalage de caméra horizontal optionnel (px), pour la parallaxe.
   * @returns void.
   */
  update(dt: number, cameraX: number = 0): void {
    void cameraX;
    this.time += dt;
    this.scroll += ARENA.scrollSpeed * dt;
    this.rainFall += ARENA.rainSpeed * dt;
  }

  /**
   * Dessine toutes les couches (du fond vers l'avant), chaque couche décalée
   * par `parallaxX * facteur` avec rebouclage positif.
   * @param parallaxX Décalage horizontal de parallaxe (px, typiquement `cameraX`).
   * @returns void.
   */
  render(parallaxX: number = 0): void {
    const ctx = this.ctx;
    const W = this.W;
    const size = ARENA.windowSize;

    // a. Ciel.
    ctx.fillStyle = PALETTE.deepBlack;
    ctx.fillRect(0, 0, W, this.H);
    ctx.fillStyle = this.skyGrad;
    ctx.fillRect(0, 0, W, this.groundY);

    // b. Skyline lointain (parallaxe faible).
    const offFar = -wrap(this.scroll * ARENA.parallaxFar + parallaxX * ARENA.parallaxFar, W);
    this.drawSkyline(this.far, offFar, PALETTE.arenaSkylineFar);
    this.drawWindows(this.farWindows, offFar, size, PALETTE.cyan, 0.35);

    // c. Panneaux holographiques.
    const offMid = -wrap(this.scroll * ARENA.parallaxMid + parallaxX * ARENA.parallaxMid, W);
    this.drawPanels(offMid);

    // b'. Skyline proche (devant les panneaux).
    this.drawSkyline(this.near, offMid, PALETTE.arenaSkylineNear);
    this.drawWindows(this.nearWindows, offMid, size, PALETTE.magenta, 0.45);

    // d. Pluie de néon (2 passes : cyan puis magenta).
    const offNear = -wrap(this.scroll * ARENA.parallaxNear + parallaxX * ARENA.parallaxNear, W);
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass === 0 ? PALETTE.cyan : PALETTE.magenta;
      ctx.beginPath();
      for (let i = 0; i < this.rainX.length; i++) {
        if ((this.rainColor[i] ?? 0) !== pass) continue;
        const x = wrap((this.rainX[i] ?? 0) + offNear, W);
        const y = wrap((this.rainY0[i] ?? 0) + this.rainFall * (this.rainMul[i] ?? 1), this.H);
        ctx.moveTo(x, y);
        ctx.lineTo(x - 2, y + ARENA.rainLen);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // e. Sol réfléchissant.
    ctx.fillStyle = this.floorGrad;
    ctx.fillRect(0, this.groundY, W, this.H - this.groundY);
    this.drawFloorStripes();

    // f. Ligne d'horizon néon : seul shadowBlur de la frame.
    drawNeonLine(ctx, 0, this.groundY, W, this.groundY, this.horizonStyle);
  }

  /** Dessine une couche de silhouettes avec rebouclage horizontal (2 copies). */
  private drawSkyline(buildings: Building[], off: number, color: string): void {
    const ctx = this.ctx;
    const W = this.W;
    ctx.fillStyle = color;
    for (const b of buildings) {
      const x = b.x + off;
      const y = this.groundY - b.h;
      if (x < W) {
        ctx.fillRect(x, y, b.w, b.h);
        if (x + b.w > W) ctx.fillRect(x - W, y, b.w, b.h);
        if (x < 0) ctx.fillRect(x + W, y, b.w, b.h);
      }
    }
  }

  /** Dessine les fenêtres d'une couche, groupées par une seule couleur. */
  private drawWindows(windows: Window[], off: number, size: number, color: string, alpha: number): void {
    const ctx = this.ctx;
    const W = this.W;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    for (const w of windows) {
      const x = w.x + off;
      if (x < W) {
        ctx.fillRect(x, w.y, size, size);
        if (x + size > W) ctx.fillRect(x - W, w.y, size, size);
        if (x < 0) ctx.fillRect(x + W, w.y, size, size);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Dessine les panneaux holographiques translucides (remplissage + 1 contour). */
  private drawPanels(off: number): void {
    const ctx = this.ctx;
    const W = this.W;
    const table = ARENA.flickerTableSize;
    const idx = Math.floor(this.time * ARENA.flickerHz) % table;
    for (const p of this.panels) {
      const x = p.x + off;
      if (x > W || x + p.w < 0) continue;
      const f = this.flicker[(idx + p.flickerOffset) % table] ?? 1;
      ctx.globalAlpha = ARENA.panelAlpha * f;
      ctx.fillStyle = p.color;
      ctx.fillRect(x, p.y, p.w, p.h);
      ctx.globalAlpha = Math.min(1, ARENA.panelAlpha * 4 * f);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, p.y);
      ctx.lineTo(x + p.w, p.y);
      ctx.lineTo(x + p.w, p.y + p.h);
      ctx.lineTo(x, p.y + p.h);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** Dessine 3 bandes de reflet translucides sur le sol, scintillantes. */
  private drawFloorStripes(): void {
    const ctx = this.ctx;
    const table = ARENA.flickerTableSize;
    const idx = Math.floor(this.time * ARENA.flickerHz) % table;
    const depth = this.H - this.groundY;
    const colors: readonly string[] = [PALETTE.cyan, PALETTE.magenta, PALETTE.violet];
    for (let i = 0; i < colors.length; i++) {
      const f = this.flicker[(idx + i * 11) % table] ?? 1;
      ctx.globalAlpha = ARENA.floorStripeAlpha * f;
      ctx.fillStyle = colors[i] ?? PALETTE.cyan;
      ctx.fillRect(0, this.groundY + depth * (0.12 + i * 0.28), this.W, 3);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Remet le décor à l'état initial (temps, défilement, pluie) ; la séquence
   * de rendu des frames suivantes redevient identique à celle d'une instance
   * neuve (même graine).
   * @returns void.
   */
  reset(): void {
    this.time = 0;
    this.scroll = 0;
    this.rainFall = 0;
  }
}
