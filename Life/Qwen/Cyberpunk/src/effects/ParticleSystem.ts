/**
 * Système de particules (T-016).
 * Pool fixe pré-alloué de `PARTICLES.max` particules mutables, recyclées par
 * curseur circulaire quand le pool est plein (jamais de throw, jamais de
 * splice/filter, aucune allocation par frame dans update/render).
 * Les couleurs sont fournies par l'appelant (palettes FighterPalette) : ce
 * module ne définit aucun littéral couleur.
 */
import { PARTICLES, RENDER, TIMING } from '../config/GameConfig';
import { clamp, rand, randRange } from '../core/Math';

/** Type d'une particule. */
export type ParticleKind = 'spark' | 'trail' | 'ring' | 'text' | 'dust';

/**
 * Configuration d'un burst de particules.
 * Les options omises restent absentes (pas de `undefined` explicite) et sont
 * complétées par les valeurs de {@link PARTICLES}.
 */
export type BurstConfig = {
  /** Type de particules à émettre. */
  readonly kind: ParticleKind;
  /** Couleur (string opaque ou rgba()) fournie par l'appelant. */
  readonly color: string;
  /** Nombre de particules à émettre (défaut : 1, sauf dust = PARTICLES.dustCount). */
  readonly count?: number;
  /** Vitesse initiale max px/frame (défaut selon le type). */
  readonly speed?: number;
  /** Durée de vie en frames (défaut selon le type). */
  readonly life?: number;
  /** Gravité px/frame² (défaut selon le type). */
  readonly gravity?: number;
  /** Rayon/taille initiale px (défaut selon le type). */
  readonly size?: number;
  /** Libellé d'une particule text (ex. « 3 HITS »). */
  readonly text?: string;
  /** Police canvas d'une particule text (défaut : RENDER.uiFont). */
  readonly font?: string;
};

/** Particule plate et mutable : un seul type, tous les champs réutilisés par kind. */
type Particle = {
  alive: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Vie restante en frames. */
  life: number;
  /** Vie initiale en frames (pour l'alpha life/maxLife). */
  maxLife: number;
  /** Rayon (spark/trail/dust) ou rayon courant (ring). */
  size: number;
  /** Croissance du rayon par frame (ring). */
  grow: number;
  color: string;
  /** Libellé (text). */
  text: string;
  /** Police (text). */
  font: string;
  /** Gravité px/frame². */
  gravity: number;
  /** Multiplicateur de vélocité par frame. */
  drag: number;
};

/**
 * Système de particules : pool fixe de 500 particules, recyclage circulaire.
 * Les particules actives occupent les indices `[0, activeCount())` du pool ;
 * une particule morte est retirée par swap-remove avec le dernier actif.
 */
export class ParticleSystem {
  /** Pool pré-alloué (jamais redimensionné). */
  private readonly pool: Particle[] = [];
  /** Nombre de particules actives. */
  private count = 0;
  /** Curseur circulaire de recyclage quand le pool est plein. */
  private cursor = 0;

  /** Construit le pool : toutes les particules sont allouées une seule fois. */
  constructor() {
    for (let i = 0; i < PARTICLES.max; i++) {
      this.pool.push({
        alive: false,
        kind: 'spark',
        x: 0, y: 0, vx: 0, vy: 0,
        life: 0, maxLife: 1,
        size: 0, grow: 0,
        color: '',
        text: '', font: '',
        gravity: 0, drag: 1,
      });
    }
  }

  /**
   * Nombre de particules vivantes.
   * @returns Nombre d'actifs (0..PARTICLES.max).
   */
  activeCount(): number {
    return this.count;
  }

  /** Remet le pool à zéro (toutes les particules meurent). */
  clear(): void {
    this.count = 0;
    this.cursor = 0;
  }

  /**
   * Émet un burst de particules. Si le pool est plein, la particule la plus
   * « ancienne » au sens du curseur circulaire est écrasée (jamais de throw).
   * @param x Abscisse du point d'émission px.
   * @param y Ordonnée du point d'émission px.
   * @param config Configuration du burst (couleur obligatoire, options omises).
   * @returns Rien.
   */
  spawnBurst(x: number, y: number, config: BurstConfig): void {
    const kind = config.kind;
    const color = config.color;
    const defaultCount = kind === 'dust' ? PARTICLES.dustCount : 1;
    const count = Math.max(0, Math.floor(config.count ?? defaultCount));
    for (let i = 0; i < count; i++) {
      this.spawnOne(x, y, config, kind, color, i, count);
    }
  }

  /**
   * Émet des étincelles d'impact (radialement, avec gravité).
   * @param x Abscisse px.
   * @param y Ordonnée px.
   * @param color Couleur fournie par l'appelant.
   * @param count Nombre d'étincelles (défaut : PARTICLES.impactCount).
   * @returns Rien.
   */
  spawnSparks(x: number, y: number, color: string, count?: number): void {
    const cfg: BurstConfig = count === undefined
      ? { kind: 'spark', color, count: PARTICLES.impactCount }
      : { kind: 'spark', color, count };
    this.spawnBurst(x, y, cfg);
  }

  /**
   * Émet un anneau d'explosion qui se dilate.
   * @param x Abscisse px.
   * @param y Ordonnée px.
   * @param color Couleur fournie par l'appelant.
   * @returns Rien.
   */
  spawnRing(x: number, y: number, color: string): void {
    this.spawnBurst(x, y, { kind: 'ring', color });
  }

  /**
   * Émet un texte flottant (compteur de combo) qui monte.
   * @param x Abscisse px.
   * @param y Ordonnée px.
   * @param label Libellé affiché.
   * @param color Couleur fournie par l'appelant.
   * @returns Rien.
   */
  spawnText(x: number, y: number, label: string, color: string): void {
    this.spawnBurst(x, y, { kind: 'text', color, text: label });
  }

  /**
   * Émet de la poussière d'atterrissage (montante, dispersée horizontalement).
   * @param x Abscisse px.
   * @param y Ordonnée px.
   * @param color Couleur fournie par l'appelant.
   * @param count Nombre de particules (défaut : PARTICLES.dustCount).
   * @returns Rien.
   */
  spawnDust(x: number, y: number, color: string, count?: number): void {
    const cfg: BurstConfig = count === undefined
      ? { kind: 'dust', color }
      : { kind: 'dust', color, count };
    this.spawnBurst(x, y, cfg);
  }

  /**
   * Émet une particule de traînée de mouvement.
   * @param x Abscisse px.
   * @param y Ordonnée px.
   * @param color Couleur fournie par l'appelant.
   * @returns Rien.
   */
  spawnTrail(x: number, y: number, color: string): void {
    this.spawnBurst(x, y, { kind: 'trail', color });
  }

  /**
   * Intègre les particules actives et retire celles qui sont mortes.
   * @param dtSec Pas de temps en SECONDES (convention Scene), converti en frames.
   * @returns Rien.
   */
  update(dtSec: number): void {
    const f = dtSec * TIMING.fixedStepHz;
    if (f <= 0) return;
    let i = 0;
    while (i < this.count) {
      const p = this.pool[i];
      if (!p) {
        i++;
        continue;
      }
      p.life -= f;
      if (p.life <= 0) {
        this.killAt(i);
        continue;
      }
      p.vy += p.gravity * f;
      const d = Math.pow(p.drag, f);
      p.vx *= d;
      p.vy *= d;
      p.x += p.vx * f;
      p.y += p.vy * f;
      if (p.grow !== 0) p.size += p.grow * f;
      i++;
    }
  }

  /**
   * Dessine les particules actives avec un blending additif ('lighter').
   * Le glow est simulé (halo + cœur), sans shadowBlur par particule.
   * @param ctx Contexte 2D canvas (passé en paramètre : rien au niveau module).
   * @returns Rien.
   */
  render(ctx: CanvasRenderingContext2D): void {
    if (this.count === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < this.count; i++) {
      const p = this.pool[i];
      if (!p || !p.alive) continue;
      const t = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = t;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      switch (p.kind) {
        case 'spark': {
          const speed = Math.hypot(p.vx, p.vy);
          const len = clamp(speed * 1.5, p.size, 24);
          const nx = speed > 0.0001 ? p.vx / speed : 0;
          const ny = speed > 0.0001 ? p.vy / speed : -1;
          ctx.lineWidth = Math.max(1, p.size);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - nx * len, p.y - ny * len);
          ctx.stroke();
          // Halo faible + cœur fort (glow simulé).
          ctx.globalAlpha = t * 0.25;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = t;
          break;
        }
        case 'trail': {
          ctx.globalAlpha = t * 0.6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(0.5, p.size * t), 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'ring': {
          ctx.lineWidth = PARTICLES.ringWidth;
          ctx.globalAlpha = t * 0.3;
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(0, p.size), 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = t;
          break;
        }
        case 'text': {
          ctx.font = p.font;
          ctx.globalAlpha = t;
          ctx.fillText(p.text, p.x, p.y);
          break;
        }
        case 'dust': {
          ctx.globalAlpha = t * 0.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(0.5, p.size * (1.5 - t * 0.5)), 0, Math.PI * 2);
          ctx.fill();
          break;
        }
      }
    }
    ctx.restore();
  }

  /**
   * Émet une particule dans le pool (slot libre, ou recyclage circulaire si plein).
   * @param x Abscisse px.
   * @param y Ordonnée px.
   * @param config Configuration du burst (source des options).
   * @param kind Type de particule.
   * @param color Couleur.
   * @param index Rang de la particule dans le burst (0..count-1).
   * @param count Taille du burst (direction radiale).
   * @returns Rien.
   */
  private spawnOne(
    x: number, y: number, config: BurstConfig,
    kind: ParticleKind, color: string, index: number, count: number,
  ): void {
    let slot: number;
    if (this.count < PARTICLES.max) {
      slot = this.count;
      this.count++;
    } else {
      slot = this.cursor % PARTICLES.max;
      this.cursor = (this.cursor + 1) % PARTICLES.max;
    }
    const p = this.pool[slot];
    if (!p) return;

    let speed = config.speed ?? PARTICLES.maxSpeed;
    let life = config.life ?? PARTICLES.life;
    let gravity = config.gravity ?? PARTICLES.gravity;
    let size = config.size ?? 2;
    let vx = 0;
    let vy = 0;
    let grow = 0;
    let drag: number = PARTICLES.drag;
    let text = '';
    let font = '';

    switch (kind) {
      case 'spark': {
        const angle = count > 1 ? (index / count) * Math.PI * 2 + randRange(-0.2, 0.2) : rand(Math.PI * 2);
        const v = speed * randRange(0.4, 1);
        vx = Math.cos(angle) * v;
        vy = Math.sin(angle) * v;
        size = config.size ?? 2;
        break;
      }
      case 'trail': {
        life = config.life ?? PARTICLES.trailLife;
        gravity = config.gravity ?? 0;
        speed = config.speed ?? 0;
        size = config.size ?? 3;
        vx = randRange(-0.5, 0.5) * speed;
        vy = randRange(-0.5, 0.5) * speed;
        drag = 1;
        break;
      }
      case 'ring': {
        life = config.life ?? PARTICLES.ringLife;
        gravity = config.gravity ?? 0;
        speed = config.speed ?? 0;
        size = config.size ?? 0;
        grow = PARTICLES.ringExpand;
        drag = 1;
        break;
      }
      case 'text': {
        life = config.life ?? PARTICLES.textLife;
        gravity = config.gravity ?? 0;
        vy = -(config.speed ?? PARTICLES.textRise);
        drag = 1;
        text = config.text ?? '';
        font = config.font ?? RENDER.uiFont;
        break;
      }
      case 'dust': {
        life = config.life ?? PARTICLES.dustLife;
        gravity = config.gravity ?? 0;
        speed = config.speed ?? PARTICLES.dustSpread;
        size = config.size ?? 4;
        vx = randRange(-1, 1) * speed;
        vy = -randRange(0.3, 1) * speed;
        drag = 0.9;
        break;
      }
    }

    p.alive = true;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.life = life;
    p.maxLife = Math.max(1, life);
    p.size = size;
    p.grow = grow;
    p.color = color;
    p.text = text;
    p.font = font;
    p.gravity = gravity;
    p.drag = drag;
  }

  /**
   * Tue la particule à l'index `i` par swap-remove avec le dernier actif.
   * @param i Index de la particule morte dans le pool.
   * @returns Rien.
   */
  private killAt(i: number): void {
    const p = this.pool[i];
    if (p) p.alive = false;
    this.count--;
    const last = this.pool[this.count];
    const cur = this.pool[i];
    if (last && cur && i !== this.count) {
      // Swap-remove : on remonte la dernière active au trou.
      cur.kind = last.kind;
      cur.x = last.x; cur.y = last.y;
      cur.vx = last.vx; cur.vy = last.vy;
      cur.life = last.life; cur.maxLife = last.maxLife;
      cur.size = last.size; cur.grow = last.grow;
      cur.color = last.color;
      cur.text = last.text; cur.font = last.font;
      cur.gravity = last.gravity; cur.drag = last.drag;
      cur.alive = true;
    }
  }
}
